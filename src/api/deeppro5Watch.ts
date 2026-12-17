import { resolveDashboardSymbol } from "../config.js";
import { fetchKiteQuotes, type KiteQuote } from "../data/quoteFeed.js";
import { fetchPnbCandles } from "../data/pnbFeed.js";
import { buildIndicatorSnapshots } from "../indicators/compute.js";
import { kiteIntervalForBbProximity } from "../rules/bbProximityInterval.js";
import {
  classifyBbBottomMatch,
  classifyBbTopMatch,
} from "../rules/bollingerUtils.js";
import {
  DEEPPRO5_DEFAULT_MINUTES,
  deeppro5DeadlineMs,
  deeppro5FirstCandleOpenMs,
  evaluateDeeppro5,
  parseDeeppro5Minutes,
  type Deeppro5Candle,
  type Deeppro5LevelSample,
  type Deeppro5Minutes,
  type Deeppro5Touch,
} from "../rules/deeppro5Decision.js";
import { evaluateDeeppro6 } from "../rules/deeppro6Decision.js";
import { getSamcoProfitPct, getSamcoStopLossPct } from "../samco/samcoRuntimeSettings.js";
import {
  SECTOR_WATCHLIST,
  type SectorWatchlistEntry,
} from "../symbols/sectorWatchlist.js";
import type {
  DayScanSimulationExit,
  DayScanSimulationPayload,
  DayScanSimulationSignal,
  DayScanSimulationSummary,
  DeepakBbMatchType,
  DeepakDayScanError,
  DeepakDayScanPayload,
  DeepakDayScanSummary,
  DeepakDayScanTrade,
} from "../types.js";
import { isStopLossHit, normalizeStopLossPct } from "../utils/stopLossPct.js";
import { formatIstTime, getIstTimeParts, isValidAnalysisDate } from "../utils/marketTime.js";
import { validateDayScanDate } from "./buildDeepakDayScanPayload.js";

export const DEEPPRO5_SAMPLE_MS = 3_000;
/** Quotes are read in batches so the page can name the stocks in the current pass. */
const QUOTE_CHUNK = 20;
const DEEPPRO5_IDLE_MS = 10 * 60 * 1000;
const DEEPPRO5_MAX_SAMPLES = 4_000;
/** A full session of 3-second quotes, so an earlier window can still hit its exit. */
const DEEPPRO6_MAX_SAMPLES = 12_000;
const SESSION_CLOSE_MINUTE = 15 * 60 + 30;
/** A stock that just triggered stays out of the next Deeppro6 entries for 15 minutes. */
const DEEPPRO6_REPEAT_COOLDOWN_MS = 15 * 60 * 1000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const CANDLE_FETCH_LIMIT = 4;
const CANDLE_ATTEMPTS = 3;

export interface Deeppro5WatchStatus {
  phase: "idle" | "collecting" | "signaled" | "historical";
  elapsedMs: number;
  windowMs: number;
  minutes: Deeppro5Minutes;
  symbolCount: number;
  sampledSymbols: number;
  note: string;
}

export interface Deeppro5QuoteFetcher {
  (symbols: string[]): Promise<Record<string, KiteQuote>>;
}

export interface Deeppro5CandleFetcher {
  (entry: SectorWatchlistEntry, minutes: Deeppro5Minutes, date: string): Promise<Deeppro5Candle[]>;
}

interface FrozenSignal {
  side: "BUY" | "SELL";
  entryPrice: number;
  entryAtMs: number;
  entryTimeIst: string;
  reason: string;
  bidTouches: number;
  offerTouches: number;
  bbMatchType: DeepakBbMatchType;
  /** 1-based pass of three candles. Deeppro5 stays on 1. */
  windowNumber: number;
}

interface SymbolBook {
  entry: SectorWatchlistEntry;
  samples: Deeppro5LevelSample[];
  lastTouchKey: string | null;
  candles: Deeppro5Candle[];
  decided: boolean;
  signals: FrozenSignal[];
}

interface ExitFill {
  timeIst: string;
  price: number;
  targetHit: boolean;
  stopLossHit: boolean;
}

export interface Deeppro5Watch {
  readonly date: string;
  readonly minutes: Deeppro5Minutes;
  start(): void;
  stop(): void;
  isRunning(): boolean;
  touch(nowMs: number): void;
  sampleOnce(): Promise<void>;
  toPayload(options?: {
    profitPct?: number;
    stopLossPct?: number | null;
    now?: Date;
  }): DayScanSimulationPayload;
}

function pricePaise(value: number): number {
  return Math.round(value * 100);
}

function samePrice(left: number, right: number): boolean {
  return Number.isFinite(left) && Number.isFinite(right) && pricePaise(left) === pricePaise(right);
}

function fattest(
  levels: Array<{ price: number; quantity: number }>,
): { price: number; quantity: number } | null {
  let best: { price: number; quantity: number } | null = null;
  for (const level of levels) {
    if (!Number.isFinite(level.price) || !Number.isFinite(level.quantity)) {
      continue;
    }
    if (!best || level.quantity > best.quantity) {
      best = level;
    }
  }
  return best;
}

function touchSide(
  lastPrice: number,
  bidPrice: number | null,
  offerPrice: number | null,
): Deeppro5Touch | null {
  const bid = bidPrice != null && samePrice(lastPrice, bidPrice);
  const offer = offerPrice != null && samePrice(lastPrice, offerPrice);
  if (bid && offer) {
    return "both";
  }
  if (bid) {
    return "highest_bid";
  }
  if (offer) {
    return "highest_offer";
  }
  return null;
}

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function roundTripProfit(side: "BUY" | "SELL", entryPrice: number, exitPrice: number): number {
  if (side === "BUY") {
    return exitPrice - entryPrice;
  }
  return entryPrice - exitPrice;
}

function favourableHit(
  side: "BUY" | "SELL",
  entryPrice: number,
  markPrice: number,
  profitPct: number,
): boolean {
  if (!Number.isFinite(profitPct) || profitPct <= 0 || entryPrice === 0) {
    return false;
  }
  const move =
    side === "BUY"
      ? ((markPrice - entryPrice) / entryPrice) * 100
      : ((entryPrice - markPrice) / entryPrice) * 100;
  return move >= profitPct;
}

function findExit(
  signal: FrozenSignal,
  samples: Deeppro5LevelSample[],
  profitPct: number,
  stopLossPct: number | null,
): ExitFill | null {
  for (const sample of samples) {
    if (sample.atMs <= signal.entryAtMs) {
      continue;
    }
    const price = sample.lastPrice;
    if (!Number.isFinite(price)) {
      continue;
    }
    const stopped = isStopLossHit(signal.side, signal.entryPrice, price, stopLossPct);
    const target = favourableHit(signal.side, signal.entryPrice, price, profitPct);
    if (!stopped && !target) {
      continue;
    }
    return {
      timeIst: formatIstTime(new Date(sample.atMs)),
      price,
      targetHit: target && !stopped,
      stopLossHit: stopped,
    };
  }
  return null;
}

function emptySummary(symbolCount: number, errorCount: number): DayScanSimulationSummary {
  return {
    stocksScanned: symbolCount,
    stocksWithSignals: 0,
    entryCount: 0,
    exitCount: 0,
    openPositions: 0,
    buyCount: 0,
    sellCount: 0,
    targetsHit: 0,
    stopsHit: 0,
    avgProfit: null,
    errorCount,
  };
}

async function mapPool<T>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      if (current !== undefined) {
        await run(current);
      }
    }
  });
  await Promise.all(workers);
}

export async function fetchDeeppro5Candles(
  entry: SectorWatchlistEntry,
  minutes: Deeppro5Minutes,
  date: string,
): Promise<Deeppro5Candle[]> {
  const dashboardSymbol = resolveDashboardSymbol(entry.tradingSymbol);
  const candles = await fetchPnbCandles({
    symbol: dashboardSymbol.tradingSymbol,
    exchange: dashboardSymbol.exchange,
    segment: dashboardSymbol.segment,
    analysisDate: date,
    interval: minutes === 15 ? "15m" : "5m",
    historicalInterval: kiteIntervalForBbProximity(minutes),
  });
  return buildIndicatorSnapshots(candles).map((snapshot) => ({
    openMs: snapshot.timestamp.getTime(),
    open: snapshot.open,
    high: snapshot.high,
    low: snapshot.low,
    close: snapshot.close,
    bbUpper: snapshot.bollinger.upper,
    bbLower: snapshot.bollinger.lower,
  }));
}

/** 15:30 IST on the same calendar day as `atMs`. */
function sessionCloseMs(atMs: number): number {
  const ist = new Date(atMs + IST_OFFSET_MS);
  const minuteOfDay = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const intoMinuteMs = ist.getUTCSeconds() * 1000 + ist.getUTCMilliseconds();
  const midnightMs = atMs - (minuteOfDay * 60 * 1000 + intoMinuteMs);
  return midnightMs + SESSION_CLOSE_MINUTE * 60 * 1000;
}

function closedCandles(
  candles: Deeppro5Candle[],
  startedAtMs: number,
  minutes: Deeppro5Minutes,
  nowMs: number,
): Deeppro5Candle[] {
  const intervalMs = minutes * 60 * 1000;
  const firstOpen = deeppro5FirstCandleOpenMs(startedAtMs, minutes);
  const deadline = deeppro5DeadlineMs(startedAtMs, minutes);
  return candles.filter((candle) => {
    const closeMs = candle.openMs + intervalMs;
    return candle.openMs >= firstOpen && closeMs <= Math.min(nowMs, deadline);
  });
}

function matchTypeFor(
  candles: Deeppro5Candle[],
  side: "BUY" | "SELL",
): DeepakBbMatchType {
  for (const candle of candles) {
    if (side === "BUY" && candle.close > candle.open) {
      if (classifyBbTopMatch(candle.bbUpper, candle.high, candle.close) === "crossed") {
        return "crossed";
      }
    }
    if (side === "SELL" && candle.close < candle.open) {
      if (classifyBbBottomMatch(candle.bbLower, candle.low, candle.close) === "crossed") {
        return "crossed";
      }
    }
  }
  return "close";
}

export type DeepproBandRule = "deeppro5" | "deeppro6";

export function createDeeppro5Watch(input: {
  date: string;
  minutes?: Deeppro5Minutes;
  /** Deeppro6 uses the same watch and drops the order-book step gate. */
  rule?: DeepproBandRule;
  now?: () => number;
  fetchQuotes?: Deeppro5QuoteFetcher;
  fetchCandles?: Deeppro5CandleFetcher;
  watchlist?: SectorWatchlistEntry[];
  sampleIntervalMs?: number;
}): Deeppro5Watch {
  const date = input.date;
  const minutes = input.minutes ?? DEEPPRO5_DEFAULT_MINUTES;
  const rule = input.rule ?? "deeppro5";
  const label = rule === "deeppro6" ? "Deeppro6" : "Deeppro5";
  const errorSymbol = rule === "deeppro6" ? "DEEPPRO6" : "DEEPPRO5";
  const now = input.now ?? (() => Date.now());
  const fetchQuotes = input.fetchQuotes ?? fetchKiteQuotes;
  const fetchCandles = input.fetchCandles ?? fetchDeeppro5Candles;
  const watchlist = input.watchlist ?? SECTOR_WATCHLIST;
  const sampleIntervalMs = input.sampleIntervalMs ?? DEEPPRO5_SAMPLE_MS;
  const startedAtMs = now();
  let windowStartedAtMs = startedAtMs;
  let deadlineMs = deeppro5DeadlineMs(windowStartedAtMs, minutes);
  const windowMs = Math.max(minutes * 60 * 1000, deadlineMs - startedAtMs);
  let windowIndex = 0;
  let sessionFinished = false;
  const sampleCap = rule === "deeppro6" ? DEEPPRO6_MAX_SAMPLES : DEEPPRO5_MAX_SAMPLES;
  const books = new Map<string, SymbolBook>();
  for (const entry of watchlist) {
    books.set(entry.tradingSymbol, {
      entry,
      samples: [],
      lastTouchKey: null,
      candles: [],
      decided: false,
      signals: [],
    });
  }

  let running = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastError: string | null = null;
  let lastReadMs = startedAtMs;
  let sampling = false;
  let candleAttempts = 0;
  let candlesLoaded = false;
  let activity: "quotes" | "candles" | "watching" = "watching";
  let readingSymbols: string[] = [];

  function noteSample(book: SymbolBook, quote: KiteQuote, atMs: number): void {
    const bid = fattest(quote.bids);
    const offer = fattest(quote.asks);
    const touched = touchSide(quote.lastPrice, bid?.price ?? null, offer?.price ?? null);
    let edge: Deeppro5Touch | null = null;
    if (!touched) {
      book.lastTouchKey = null;
    } else {
      const key = [touched, quote.lastPrice, bid?.price ?? "", offer?.price ?? ""].join("|");
      if (key !== book.lastTouchKey) {
        edge = touched;
      }
      book.lastTouchKey = key;
    }
    book.samples.push({
      atMs,
      lastPrice: quote.lastPrice,
      highestBidPrice: bid?.price ?? null,
      highestOfferPrice: offer?.price ?? null,
      touched: edge,
    });
    if (book.samples.length > sampleCap) {
      book.samples.splice(0, book.samples.length - sampleCap);
    }
  }

  async function ensureCandles(): Promise<void> {
    if (candlesLoaded || candleAttempts >= CANDLE_ATTEMPTS) {
      return;
    }
    candleAttempts += 1;
    let loaded = 0;
    const inFlight = new Set<string>();
    await mapPool(watchlist, CANDLE_FETCH_LIMIT, async (entry) => {
      inFlight.add(entry.tradingSymbol);
      readingSymbols = [...inFlight];
      try {
        const candles = await fetchCandles(entry, minutes, date);
        const book = books.get(entry.tradingSymbol);
        if (book) {
          book.candles = candles;
        }
        loaded += 1;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      } finally {
        inFlight.delete(entry.tradingSymbol);
        readingSymbols = [...inFlight];
      }
    });
    if (loaded > 0) {
      candlesLoaded = true;
      if (loaded === watchlist.length) {
        lastError = null;
      }
    }
  }

  function decide(atMs: number): void {
    if (atMs < deadlineMs) {
      return;
    }
    if (!candlesLoaded && candleAttempts < CANDLE_ATTEMPTS) {
      return;
    }
    for (const book of books.values()) {
      if (book.decided) {
        continue;
      }
      book.decided = true;
      const windowSamples = book.samples.filter(
        (sample) => sample.atMs >= windowStartedAtMs && sample.atMs <= deadlineMs,
      );
      const candles = closedCandles(book.candles, windowStartedAtMs, minutes, deadlineMs);
      const decision =
        rule === "deeppro6"
          ? evaluateDeeppro6({ candles, minutes, windowComplete: true })
          : evaluateDeeppro5({
              samples: windowSamples,
              candles,
              minutes,
              windowComplete: true,
            });
      const last = windowSamples[windowSamples.length - 1];
      if (!decision.side || !last || !Number.isFinite(last.lastPrice)) {
        continue;
      }
      if (
        rule === "deeppro6" &&
        book.signals.some(
          (signal) => last.atMs - signal.entryAtMs < DEEPPRO6_REPEAT_COOLDOWN_MS,
        )
      ) {
        continue;
      }
      book.signals.push({
        side: decision.side,
        entryPrice: last.lastPrice,
        entryAtMs: last.atMs,
        entryTimeIst: formatIstTime(new Date(last.atMs)),
        reason: decision.reason,
        bidTouches: "bidTouches" in decision ? decision.bidTouches : 0,
        offerTouches: "offerTouches" in decision ? decision.offerTouches : 0,
        bbMatchType:
          "matchType" in decision && decision.matchType
            ? decision.matchType
            : matchTypeFor(candles, decision.side),
        windowNumber: windowIndex + 1,
      });
    }
    rollWindow(atMs);
  }

  function rollWindow(atMs: number): void {
    if (rule !== "deeppro6" || sessionFinished || atMs < deadlineMs) {
      return;
    }
    if (!candlesLoaded && candleAttempts < CANDLE_ATTEMPTS) {
      return;
    }
    const nextStart = deadlineMs;
    const nextDeadline = deeppro5DeadlineMs(nextStart, minutes);
    if (nextDeadline > sessionCloseMs(nextStart)) {
      sessionFinished = true;
      return;
    }
    windowIndex += 1;
    windowStartedAtMs = nextStart;
    deadlineMs = nextDeadline;
    candlesLoaded = false;
    candleAttempts = 0;
    for (const book of books.values()) {
      book.decided = false;
    }
  }

  async function sampleOnce(): Promise<void> {
    const atMs = now();
    activity = "quotes";
    try {
      for (let index = 0; index < watchlist.length; index += QUOTE_CHUNK) {
        const chunk = watchlist.slice(index, index + QUOTE_CHUNK);
        readingSymbols = chunk.map((entry) => entry.tradingSymbol);
        try {
          const quotes =
            chunk.length > 0
              ? await fetchQuotes(chunk.map((entry) => `NSE:${entry.tradingSymbol}`))
              : {};
          lastError = null;
          for (const entry of chunk) {
            const quote = quotes[`NSE:${entry.tradingSymbol}`] ?? quotes[entry.tradingSymbol];
            const book = books.get(entry.tradingSymbol);
            if (!quote || !book || !Number.isFinite(quote.lastPrice)) {
              continue;
            }
            noteSample(book, quote, atMs);
          }
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error);
        }
      }
    } finally {
      readingSymbols = [];
      activity = "watching";
    }
    if (now() >= deadlineMs) {
      activity = "candles";
      try {
        await ensureCandles();
      } finally {
        readingSymbols = [];
        activity = "watching";
      }
    }
    decide(now());
  }

  async function pump(): Promise<void> {
    if (!running || sampling) {
      return;
    }
    if (now() - lastReadMs > DEEPPRO5_IDLE_MS) {
      running = false;
      return;
    }
    sampling = true;
    try {
      await sampleOnce();
    } finally {
      sampling = false;
    }
    if (!running) {
      return;
    }
    timer = setTimeout(() => {
      void pump();
    }, sampleIntervalMs);
  }

  function toPayload(options?: {
    profitPct?: number;
    stopLossPct?: number | null;
    now?: Date;
  }): DayScanSimulationPayload {
    const clock = options?.now ?? new Date(now());
    const elapsedMs =
      rule === "deeppro6"
        ? Math.max(0, Math.min(now() - windowStartedAtMs, Math.max(0, deadlineMs - windowStartedAtMs)))
        : Math.max(0, now() - startedAtMs);
    const currentWindowMs = Math.max(minutes * 60 * 1000, deadlineMs - windowStartedAtMs);
    const profitPct = options?.profitPct ?? getSamcoProfitPct(clock);
    const stopLossPct =
      options && "stopLossPct" in options
        ? normalizeStopLossPct(options.stopLossPct)
        : getSamcoStopLossPct(clock);
    decide(now());

    const entries: DayScanSimulationSignal[] = [];
    const exits: DayScanSimulationExit[] = [];
    const marks: DayScanSimulationPayload["marks"] = [];
    let sampledSymbols = 0;

    for (const book of books.values()) {
      if (book.samples.length > 0) {
        sampledSymbols += 1;
      }
      const latest = book.samples[book.samples.length - 1];
      if (book.signals.length === 0 || !latest) {
        continue;
      }
      marks.push({
        tradingSymbol: book.entry.tradingSymbol,
        price: latest.lastPrice,
        timeIst: formatIstTime(new Date(latest.atMs)),
      });
      for (const signal of book.signals) {
        const exit = findExit(signal, book.samples, profitPct, stopLossPct);
        const profitTarget = profitPct > 0 ? (signal.entryPrice * profitPct) / 100 : 0;
        const profit = exit
          ? roundTripProfit(signal.side, signal.entryPrice, exit.price)
          : null;
        const scenarioKey = `${rule} ${signal.side === "BUY" ? "buy" : "sell"} ${minutes}m`;
        const trade: DayScanSimulationSignal = {
          date,
          strategy: rule,
          side: signal.side,
          scenarioNumber: signal.windowNumber,
          scenarioKey,
          entryTimeIst: signal.entryTimeIst,
          entryPrice: signal.entryPrice,
          exitTimeIst: exit?.timeIst ?? null,
          exitPrice: exit?.price ?? null,
          targetHit: exit?.targetHit ?? false,
          profit,
          profitTarget,
          bbMatchType: signal.bbMatchType,
          symbol: book.entry.tradingSymbol,
          tradingSymbol: book.entry.tradingSymbol,
          sector: book.entry.sector,
          exitReason: exit ? (exit.stopLossHit ? "stop_loss" : "target") : null,
          stopLossHit: exit?.stopLossHit ?? false,
          markPrice: latest.lastPrice,
          confidenceFactors: [signal.reason],
        };
        entries.push(trade);
        if (exit) {
          exits.push({
            date,
            strategy: rule,
            side: signal.side,
            scenarioNumber: signal.windowNumber,
            scenarioKey,
            tradingSymbol: book.entry.tradingSymbol,
            symbol: book.entry.tradingSymbol,
            sector: book.entry.sector,
            entryTimeIst: signal.entryTimeIst,
            entryPrice: signal.entryPrice,
            exitTimeIst: exit.timeIst,
            exitPrice: exit.price,
            targetHit: exit.targetHit,
            profit,
            profitTarget,
            bbMatchType: signal.bbMatchType,
            exitReason: exit.stopLossHit ? "stop_loss" : "target",
            stopLossHit: exit.stopLossHit,
          });
        }
      }
    }

    const errors: DeepakDayScanError[] = [];
    if (lastError) {
      errors.push({ tradingSymbol: errorSymbol, sector: "", error: lastError });
    }

    const complete =
      rule === "deeppro6"
        ? sessionFinished
        : now() >= deadlineMs && (candlesLoaded || candleAttempts >= CANDLE_ATTEMPTS);
    const clockLabel = formatIstTime(clock);
    const buyCount = entries.filter((entry) => entry.side === "BUY").length;
    const sellCount = entries.filter((entry) => entry.side === "SELL").length;
    const completedWindows = sessionFinished ? windowIndex + 1 : windowIndex;
    const sent =
      rule === "deeppro6" && completedWindows > 0
        ? ` · ${buyCount} buy, ${sellCount} sell sent · exits follow profit % and stop-loss %`
        : "";
    const note =
      rule === "deeppro6"
        ? sessionFinished
          ? `${label} · ${clockLabel} IST · session complete · ${completedWindows} window${completedWindows === 1 ? "" : "s"} · ${minutes}m candles${sent}`
          : `${label} · ${clockLabel} IST · window ${windowIndex + 1} · watching ${watchlist.length} stocks · ${formatElapsed(elapsedMs)} / ${formatElapsed(currentWindowMs)} · ${minutes}m candles${sent}`
        : complete
          ? `${label} · ${clockLabel} IST · three ${minutes}m candles complete · ${buyCount} buy, ${sellCount} sell · sent to Day Order Simulator and Samco`
          : `${label} · ${clockLabel} IST · watching ${watchlist.length} stocks · ${formatElapsed(elapsedMs)} / ${formatElapsed(windowMs)} · ${minutes}m candles`;

    const profits = exits
      .map((exit) => exit.profit)
      .filter((profit): profit is number => profit != null);
    const summary: DayScanSimulationSummary = {
      stocksScanned: watchlist.length,
      stocksWithSignals: entries.length,
      entryCount: entries.length,
      exitCount: exits.length,
      openPositions: entries.length - exits.length,
      buyCount,
      sellCount,
      targetsHit: exits.filter((exit) => exit.targetHit).length,
      stopsHit: exits.filter((exit) => exit.stopLossHit).length,
      avgProfit:
        profits.length > 0
          ? profits.reduce((sum, profit) => sum + profit, 0) / profits.length
          : null,
      errorCount: errors.length,
    };

    return {
      date,
      simulation: {
        sessionIndex: 0,
        sessionCandleCount: 1,
        simulatedTimeIst: clockLabel,
      },
      entries,
      exits,
      marks,
      errors,
      summary,
      ...(rule === "deeppro6"
        ? {
            deeppro6: {
              phase: complete ? ("signaled" as const) : ("collecting" as const),
              elapsedMs,
              windowMs: currentWindowMs,
              minutes,
              symbolCount: watchlist.length,
              sampledSymbols,
              symbols: watchlist.map((entry) => entry.tradingSymbol),
              sampledNames: [...books.values()]
                .filter((book) => book.samples.length > 0)
                .map((book) => book.entry.tradingSymbol),
              readingSymbols: [...readingSymbols],
              activity,
              note,
            },
          }
        : {
            deeppro5: {
              phase: complete ? ("signaled" as const) : ("collecting" as const),
              elapsedMs,
              windowMs,
              minutes,
              symbolCount: watchlist.length,
              sampledSymbols,
              symbols: watchlist.map((entry) => entry.tradingSymbol),
              sampledNames: [...books.values()]
                .filter((book) => book.samples.length > 0)
                .map((book) => book.entry.tradingSymbol),
              readingSymbols: [...readingSymbols],
              activity,
              note,
            },
          }),
    };
  }

  return {
    date,
    minutes,
    start() {
      if (running) {
        return;
      }
      running = true;
      lastReadMs = now();
      void pump();
    },
    stop() {
      running = false;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
    isRunning: () => running,
    touch(nowMs: number) {
      lastReadMs = nowMs;
    },
    sampleOnce,
    toPayload,
  };
}

interface BandSession {
  active: Deeppro5Watch | null;
  stoppedByUser: boolean;
}

const sessions: Record<DeepproBandRule, BandSession> = {
  deeppro5: { active: null, stoppedByUser: false },
  deeppro6: { active: null, stoppedByUser: false },
};

function watchStatus(
  rule: DeepproBandRule,
  phase: "idle" | "historical",
  note: string,
  minutes: Deeppro5Minutes,
  now: Date,
) {
  return {
    phase,
    elapsedMs: 0,
    windowMs: deeppro5DeadlineMs(now.getTime(), minutes) - now.getTime(),
    minutes,
    symbolCount: SECTOR_WATCHLIST.length,
    sampledSymbols: 0,
    symbols: [] as string[],
    sampledNames: [] as string[],
    readingSymbols: [] as string[],
    activity: "watching" as const,
    note,
  };
}

function idlePayload(
  rule: DeepproBandRule,
  date: string,
  now: Date,
  phase: "idle" | "historical",
  note: string,
  minutes: Deeppro5Minutes,
): DayScanSimulationPayload {
  const errorSymbol = rule === "deeppro6" ? "DEEPPRO6" : "DEEPPRO5";
  const errors: DeepakDayScanError[] =
    phase === "historical" ? [{ tradingSymbol: errorSymbol, sector: "", error: note }] : [];
  const status = watchStatus(rule, phase, note, minutes, now);
  return {
    date,
    simulation: {
      sessionIndex: 0,
      sessionCandleCount: 1,
      simulatedTimeIst: formatIstTime(now),
    },
    entries: [],
    exits: [],
    marks: [],
    errors,
    summary: emptySummary(SECTOR_WATCHLIST.length, errors.length),
    ...(rule === "deeppro6" ? { deeppro6: status } : { deeppro5: status }),
  };
}

function readBandSimulation(
  rule: DeepproBandRule,
  input: {
    date: string;
    action: "start" | "stop" | "read";
    minutes?: unknown;
    now?: Date;
  },
  idleNote: string,
  historicalNote: string,
): DayScanSimulationPayload {
  const session = sessions[rule];
  const now = input.now ?? new Date();
  const minutes = parseDeeppro5Minutes(input.minutes);
  const today = getIstTimeParts(now).dateKey;
  if (!isValidAnalysisDate(input.date)) {
    throw new Error("Invalid date. Use YYYY-MM-DD.");
  }
  if (input.date !== today) {
    if (input.action === "stop") {
      session.active?.stop();
      session.stoppedByUser = true;
    }
    return idlePayload(rule, input.date, now, "historical", historicalNote, minutes);
  }

  if (input.action === "stop") {
    session.active?.stop();
    session.stoppedByUser = true;
  } else if (input.action === "start") {
    session.stoppedByUser = false;
    session.active?.stop();
    session.active = createDeeppro5Watch({ date: input.date, minutes, rule });
    session.active.start();
  } else if (
    session.active &&
    session.active.date === input.date &&
    !session.stoppedByUser &&
    !session.active.isRunning()
  ) {
    session.active.start();
  }

  if (!session.active || session.active.date !== input.date) {
    return idlePayload(rule, input.date, now, "idle", idleNote, minutes);
  }

  session.active.touch(now.getTime());
  return session.active.toPayload({ now });
}

export function readDeeppro5Simulation(input: {
  date: string;
  action: "start" | "stop" | "read";
  minutes?: unknown;
  now?: Date;
}): DayScanSimulationPayload {
  return readBandSimulation(
    "deeppro5",
    input,
    "Press Start to watch the sector list for three candles. Deeppro5 then sends buy and sell signals to Day Order Simulator and Samco.",
    "Deeppro5 reads the live order book and today's candles. Choose today's date and press Start.",
  );
}

export function readDeeppro6Simulation(input: {
  date: string;
  action: "start" | "stop" | "read";
  minutes?: unknown;
  now?: Date;
}): DayScanSimulationPayload {
  return readBandSimulation(
    "deeppro6",
    input,
    "Press Start to watch the sector list. Each three candles can send entries, then the next three start. Three green or red candles at the upper band are a BUY. Three red or green candles at the lower band are a SELL. Profit % and stop-loss % close each trade.",
    "Deeppro6 reads today's candles from the moment Start is pressed. Choose today's date and press Start.",
  );
}

export function resetDeeppro5WatchForTests(): void {
  sessions.deeppro5.active?.stop();
  sessions.deeppro5.active = null;
  sessions.deeppro5.stoppedByUser = false;
}

export function resetDeeppro6WatchForTests(): void {
  sessions.deeppro6.active?.stop();
  sessions.deeppro6.active = null;
  sessions.deeppro6.stoppedByUser = false;
}

function buildBandDayScanPayload(
  rule: DeepproBandRule,
  input: {
    date: string;
    now?: Date;
    minutes?: unknown;
    action?: "start" | "read" | "stop";
  },
  idleToday: (minutes: Deeppro5Minutes) => string,
  idlePast: string,
): DeepakDayScanPayload {
  const session = sessions[rule];
  const dateError = validateDayScanDate(input.date);
  if (dateError) {
    throw new Error(dateError);
  }
  const requestedMinutes = parseDeeppro5Minutes(input.minutes ?? session.active?.minutes);
  const now = input.now ?? new Date();
  const today = getIstTimeParts(now).dateKey;
  const action = input.action ?? "read";

  if (action === "stop") {
    session.active?.stop();
    session.stoppedByUser = true;
  } else if (action === "start" && input.date === today) {
    session.stoppedByUser = false;
    session.active?.stop();
    session.active = createDeeppro5Watch({
      date: input.date,
      minutes: requestedMinutes,
      rule,
    });
    session.active.start();
  } else if (
    input.date === today &&
    session.active &&
    session.active.date === input.date &&
    !session.stoppedByUser &&
    !session.active.isRunning()
  ) {
    session.active.start();
  }

  const minutes =
    session.active && session.active.date === input.date
      ? session.active.minutes
      : requestedMinutes;
  let simulation;
  if (session.active && session.active.date === input.date && !session.stoppedByUser) {
    session.active.touch(now.getTime());
    simulation = session.active.toPayload({ now });
  } else {
    simulation = idlePayload(
      rule,
      input.date,
      now,
      "idle",
      input.date === today ? idleToday(minutes) : idlePast,
      minutes,
    );
  }
  const trades: DeepakDayScanTrade[] = simulation.entries;
  const stocksWithSignals = new Set(trades.map((trade) => trade.tradingSymbol)).size;
  const profits = trades
    .map((trade) => trade.profit)
    .filter((profit): profit is number => profit != null);
  const summary: DeepakDayScanSummary = {
    stocksScanned: simulation.summary.stocksScanned,
    stocksWithSignals,
    totalSignals: trades.length,
    buyCount: simulation.summary.buyCount,
    sellCount: simulation.summary.sellCount,
    targetsHit: simulation.summary.targetsHit,
    targetsMissed: trades.filter((trade) => trade.exitTimeIst != null && !trade.targetHit).length,
    avgProfit:
      profits.length > 0
        ? profits.reduce((sum, profit) => sum + profit, 0) / profits.length
        : null,
    errorCount: simulation.errors.length,
    stopsHit: simulation.summary.stopsHit,
  };
  return {
    date: input.date,
    trades,
    errors: simulation.errors,
    summary,
    runAt: now.toISOString(),
    ...(rule === "deeppro6"
      ? { deeppro6: simulation.deeppro6 }
      : { deeppro5: simulation.deeppro5 }),
  };
}

export function buildDeeppro5DayScanPayload(input: {
  date: string;
  now?: Date;
  minutes?: unknown;
  action?: "start" | "read" | "stop";
}): DeepakDayScanPayload {
  return buildBandDayScanPayload(
    "deeppro5",
    input,
    (minutes) =>
      `Click Run Scan to watch the sector list for three ${minutes}-minute candles. The stop-loss % on this page closes a trade.`,
    "Deeppro5 reads the live order book and today's candles. Choose today's date and click Run Scan.",
  );
}

export function buildDeeppro6DayScanPayload(input: {
  date: string;
  now?: Date;
  minutes?: unknown;
  action?: "start" | "read" | "stop";
}): DeepakDayScanPayload {
  return buildBandDayScanPayload(
    "deeppro6",
    input,
    (minutes) =>
      `Click Run Scan to watch the sector list. After each three ${minutes}-minute candles, entries go out and the next three start. Three green or red candles at the upper band are a BUY. Three red or green candles at the lower band are a SELL. Profit % and stop-loss % close each trade.`,
    "Deeppro6 reads today's candles from the moment Run Scan starts. Choose today's date and click Run Scan.",
  );
}
