import { fetchKiteQuotes, type KiteQuote } from "../data/quoteFeed.js";
import {
  DEEPPRO4_WINDOW_MS,
  evaluateDeeppro4Samples,
  type Deeppro4LevelSample,
  type Deeppro4Touch,
} from "../rules/deeppro4Decision.js";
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
  DeepakDayScanError,
  DeepakDayScanPayload,
  DeepakDayScanSummary,
  DeepakDayScanTrade,
} from "../types.js";
import { isStopLossHit, normalizeStopLossPct } from "../utils/stopLossPct.js";
import { formatIstTime, getIstTimeParts, isValidAnalysisDate } from "../utils/marketTime.js";
import { validateDayScanDate } from "./buildDeepakDayScanPayload.js";

export const DEEPPRO4_SAMPLE_MS = 3_000;
/**
 * Pause sampling when nothing has read the watch.
 * Hidden browser tabs throttle timers, so this has to be long enough that
 * looking at another tab does not drop the 5-minute window.
 */
const DEEPPRO4_IDLE_MS = 10 * 60 * 1000;
const DEEPPRO4_MAX_SAMPLES = 2_500;

export interface Deeppro4WatchStatus {
  phase: "idle" | "collecting" | "signaled" | "historical";
  elapsedMs: number;
  windowMs: number;
  symbolCount: number;
  sampledSymbols: number;
  note: string;
}

export interface Deeppro4QuoteFetcher {
  (symbols: string[]): Promise<Record<string, KiteQuote>>;
}

interface FrozenSignal {
  side: "BUY" | "SELL";
  entryPrice: number;
  entryAtMs: number;
  entryTimeIst: string;
  reason: string;
  offerTouches: number;
  bidTouches: number;
}

interface SymbolBook {
  entry: SectorWatchlistEntry;
  samples: Deeppro4LevelSample[];
  lastTouchKey: string | null;
  decided: boolean;
  signal: FrozenSignal | null;
}

interface ExitFill {
  timeIst: string;
  price: number;
  targetHit: boolean;
  stopLossHit: boolean;
}

export interface Deeppro4Watch {
  readonly date: string;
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
): Deeppro4Touch | null {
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

function roundTripProfit(
  side: "BUY" | "SELL",
  entryPrice: number,
  exitPrice: number,
): number {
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
  book: SymbolBook,
  profitPct: number,
  stopLossPct: number | null,
): ExitFill | null {
  const signal = book.signal;
  if (!signal) {
    return null;
  }
  for (const sample of book.samples) {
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

export function createDeeppro4Watch(input: {
  date: string;
  now?: () => number;
  fetchQuotes?: Deeppro4QuoteFetcher;
  watchlist?: SectorWatchlistEntry[];
  windowMs?: number;
  sampleIntervalMs?: number;
}): Deeppro4Watch {
  const date = input.date;
  const now = input.now ?? (() => Date.now());
  const fetchQuotes = input.fetchQuotes ?? fetchKiteQuotes;
  const watchlist = input.watchlist ?? SECTOR_WATCHLIST;
  const windowMs = input.windowMs ?? DEEPPRO4_WINDOW_MS;
  const sampleIntervalMs = input.sampleIntervalMs ?? DEEPPRO4_SAMPLE_MS;
  const startedAtMs = now();
  const books = new Map<string, SymbolBook>();
  for (const entry of watchlist) {
    books.set(entry.tradingSymbol, {
      entry,
      samples: [],
      lastTouchKey: null,
      decided: false,
      signal: null,
    });
  }

  let running = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastError: string | null = null;
  let lastReadMs = startedAtMs;
  let sampling = false;

  function noteSample(book: SymbolBook, quote: KiteQuote, atMs: number): void {
    const bid = fattest(quote.bids);
    const offer = fattest(quote.asks);
    const touched = touchSide(quote.lastPrice, bid?.price ?? null, offer?.price ?? null);
    let edge: Deeppro4Touch | null = null;
    if (!touched) {
      book.lastTouchKey = null;
    } else {
      const key = [
        touched,
        quote.lastPrice,
        bid?.price ?? "",
        offer?.price ?? "",
      ].join("|");
      if (key !== book.lastTouchKey) {
        edge = touched;
      }
      book.lastTouchKey = key;
    }
    book.samples.push({
      atMs,
      lastPrice: quote.lastPrice,
      highestBidPrice: bid?.price ?? null,
      highestBidQty: bid?.quantity ?? null,
      highestOfferPrice: offer?.price ?? null,
      highestOfferQty: offer?.quantity ?? null,
      touched: edge,
    });
    if (book.samples.length > DEEPPRO4_MAX_SAMPLES) {
      book.samples.splice(0, book.samples.length - DEEPPRO4_MAX_SAMPLES);
    }
  }

  function decide(atMs: number): void {
    if (atMs - startedAtMs < windowMs) {
      return;
    }
    const windowEnd = startedAtMs + windowMs;
    for (const book of books.values()) {
      if (book.decided) {
        continue;
      }
      book.decided = true;
      const windowSamples = book.samples.filter((sample) => sample.atMs <= windowEnd);
      const decision = evaluateDeeppro4Samples(windowSamples, true);
      const last = windowSamples[windowSamples.length - 1];
      if (!decision.side || !last || !Number.isFinite(last.lastPrice)) {
        continue;
      }
      book.signal = {
        side: decision.side,
        entryPrice: last.lastPrice,
        entryAtMs: last.atMs,
        entryTimeIst: formatIstTime(new Date(last.atMs)),
        reason: decision.reason,
        offerTouches: decision.offerTouches,
        bidTouches: decision.bidTouches,
      };
    }
  }

  async function sampleOnce(): Promise<void> {
    const atMs = now();
    try {
      const symbols = watchlist.map((entry) => `NSE:${entry.tradingSymbol}`);
      const quotes = symbols.length > 0 ? await fetchQuotes(symbols) : {};
      lastError = null;
      for (const entry of watchlist) {
        const quote =
          quotes[`NSE:${entry.tradingSymbol}`] ?? quotes[entry.tradingSymbol];
        const book = books.get(entry.tradingSymbol);
        if (!quote || !book || !Number.isFinite(quote.lastPrice)) {
          continue;
        }
        noteSample(book, quote, atMs);
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    decide(now());
  }

  async function pump(): Promise<void> {
    if (!running || sampling) {
      return;
    }
    if (now() - lastReadMs > DEEPPRO4_IDLE_MS) {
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
    const elapsedMs = Math.max(0, now() - startedAtMs);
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
      if (!book.signal || !latest) {
        continue;
      }
      const exit = findExit(book, profitPct, stopLossPct);
      const profitTarget =
        profitPct > 0 ? (book.signal.entryPrice * profitPct) / 100 : 0;
      const profit = exit
        ? roundTripProfit(book.signal.side, book.signal.entryPrice, exit.price)
        : null;
      const trade: DayScanSimulationSignal = {
        date,
        strategy: "deeppro4",
        side: book.signal.side,
        scenarioNumber: 1,
        scenarioKey: `deeppro4 ${book.signal.side === "BUY" ? "buy" : "sell"} 5m book`,
        entryTimeIst: book.signal.entryTimeIst,
        entryPrice: book.signal.entryPrice,
        exitTimeIst: exit?.timeIst ?? null,
        exitPrice: exit?.price ?? null,
        targetHit: exit?.targetHit ?? false,
        profit,
        profitTarget,
        bbMatchType: "close",
        symbol: book.entry.tradingSymbol,
        tradingSymbol: book.entry.tradingSymbol,
        sector: book.entry.sector,
        exitReason: exit ? (exit.stopLossHit ? "stop_loss" : "target") : null,
        stopLossHit: exit?.stopLossHit ?? false,
        markPrice: latest.lastPrice,
        confidenceFactors: [book.signal.reason],
      };
      entries.push(trade);
      marks.push({
        tradingSymbol: book.entry.tradingSymbol,
        price: latest.lastPrice,
        timeIst: formatIstTime(new Date(latest.atMs)),
      });
      if (exit) {
        exits.push({
          date,
          strategy: "deeppro4",
          side: book.signal.side,
          scenarioNumber: 1,
          scenarioKey: trade.scenarioKey,
          tradingSymbol: book.entry.tradingSymbol,
          symbol: book.entry.tradingSymbol,
          sector: book.entry.sector,
          entryTimeIst: book.signal.entryTimeIst,
          entryPrice: book.signal.entryPrice,
          exitTimeIst: exit.timeIst,
          exitPrice: exit.price,
          targetHit: exit.targetHit,
          profit,
          profitTarget,
          bbMatchType: "close",
          exitReason: exit.stopLossHit ? "stop_loss" : "target",
          stopLossHit: exit.stopLossHit,
        });
      }
    }

    const errors: DeepakDayScanError[] = [];
    if (lastError) {
      errors.push({
        tradingSymbol: "DEEPPRO4",
        sector: "",
        error: lastError,
      });
    }

    const complete = elapsedMs >= windowMs;
    const clockLabel = formatIstTime(clock);
    const buyCount = entries.filter((entry) => entry.side === "BUY").length;
    const sellCount = entries.filter((entry) => entry.side === "SELL").length;
    const note = complete
      ? `Deeppro4 · ${clockLabel} IST · 5-minute watch complete · ${buyCount} buy, ${sellCount} sell · sent to Day Order Simulator and Samco`
      : `Deeppro4 · ${clockLabel} IST · watching ${watchlist.length} stocks · ${formatElapsed(elapsedMs)} / ${formatElapsed(windowMs)}`;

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
      deeppro4: {
        phase: complete ? "signaled" : "collecting",
        elapsedMs,
        windowMs,
        symbolCount: watchlist.length,
        sampledSymbols,
        note,
      },
    };
  }

  return {
    date,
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

let active: Deeppro4Watch | null = null;
/** User pressed Stop. A later read must not resume that watch. */
let stoppedByUser = false;

function idlePayload(date: string, now: Date, phase: "idle" | "historical", note: string): DayScanSimulationPayload {
  const errors: DeepakDayScanError[] =
    phase === "historical"
      ? [
          {
            tradingSymbol: "DEEPPRO4",
            sector: "",
            error: note,
          },
        ]
      : [];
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
    deeppro4: {
      phase,
      elapsedMs: 0,
      windowMs: DEEPPRO4_WINDOW_MS,
      symbolCount: SECTOR_WATCHLIST.length,
      sampledSymbols: 0,
      note,
    },
  };
}

export function readDeeppro4Simulation(input: {
  date: string;
  action: "start" | "stop" | "read";
  now?: Date;
}): DayScanSimulationPayload {
  const now = input.now ?? new Date();
  const today = getIstTimeParts(now).dateKey;
  if (!isValidAnalysisDate(input.date)) {
    throw new Error("Invalid date. Use YYYY-MM-DD.");
  }
  if (input.date !== today) {
    if (input.action === "stop") {
      active?.stop();
      stoppedByUser = true;
    }
    return idlePayload(
      input.date,
      now,
      "historical",
      "Deeppro4 reads the live order book. Choose today's date and press Start to watch the sector list for 5 minutes.",
    );
  }

  if (input.action === "stop") {
    active?.stop();
    stoppedByUser = true;
  } else if (input.action === "start") {
    // Start is a new 5-minute window. A read of a paused watch resumes the same one.
    stoppedByUser = false;
    active?.stop();
    active = createDeeppro4Watch({ date: input.date });
    active.start();
  } else if (active && active.date === input.date && !stoppedByUser && !active.isRunning()) {
    active.start();
  }

  if (!active || active.date !== input.date) {
    return idlePayload(
      input.date,
      now,
      "idle",
      "Press Start to watch the sector list for 5 minutes. Deeppro4 then sends buy and sell signals to Day Order Simulator and Samco.",
    );
  }

  active.touch(now.getTime());
  return active.toPayload({ now });
}

export function resetDeeppro4WatchForTests(): void {
  active?.stop();
  active = null;
  stoppedByUser = false;
}

/** Install a watch without starting a Kite session. Tests only. */
export function setDeeppro4WatchForTests(
  watch: Deeppro4Watch | null,
  options?: { stoppedByUser?: boolean },
): void {
  if (active && active !== watch) {
    active.stop();
  }
  active = watch;
  stoppedByUser = options?.stoppedByUser ?? false;
}

export function buildDeeppro4DayScanPayload(input: {
  date: string;
  now?: Date;
}): DeepakDayScanPayload {
  const dateError = validateDayScanDate(input.date);
  if (dateError) {
    throw new Error(dateError);
  }
  const now = input.now ?? new Date();
  const simulation =
    active && active.date === input.date
      ? active.toPayload({ now })
      : idlePayload(
          input.date,
          now,
          "idle",
          "Start Day Scan Simulator on Deeppro4 to watch the sector list for 5 minutes.",
        );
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
    targetsMissed: trades.filter((trade) => trade.exitTimeIst != null && !trade.targetHit)
      .length,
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
  };
}
