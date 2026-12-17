import { DAY_SCAN_SIMULATION } from "../config.js";
import { buildIndicatorSnapshots } from "../indicators/compute.js";
import {
  evaluateDeepak2Decision,
  evaluateDeepakDecision,
} from "../rules/deepakDecision.js";
import { evaluateDeepak3Decision } from "../rules/deepak3Decision.js";
import { evaluateDeepakWatchPartyDecision } from "../rules/deepakWatchParty.js";
import { evaluateDeepproDecision } from "../rules/deepproDecision.js";
import { evaluateDeeppro1Decision } from "../rules/deeppro1Decision.js";
import { evaluateDeeppro2Decision } from "../rules/deeppro2Decision.js";
import {
  evaluateDeeppro3Decision,
  parseDeeppro3LookbackMinutes,
  type Deeppro3LookbackMinutes,
} from "../rules/deeppro3Decision.js";
import {
  evaluateFavourableSymbolDecision,
} from "../rules/favourableSymbolRule.js";
import {
  evaluateRulePnbDecision,
  isRulePnbSymbol,
} from "../rules/rulePnbDecision.js";
import {
  evaluateRuleSunpharmaDecision,
  isRuleSunpharmaSymbol,
} from "../rules/ruleSunpharmaDecision.js";
import {
  getSectorRank,
  type SectorName,
  type SectorWatchlistEntry,
} from "../symbols/sectorWatchlist.js";
import type {
  DayScanSimulationExit,
  DayScanSimulationMark,
  DayScanSimulationPayload,
  DayScanSimulationSignal,
  DayScanSimulationSummary,
  DayScanStrategy,
  DeepakDayScanError,
  DeepakDayScanPayload,
  DeepakDayScanSummary,
  DeepakTradeSignal,
} from "../types.js";
import { formatIstTime, getIstTimeParts, isValidAnalysisDate } from "../utils/marketTime.js";
import { candleMidPrice } from "../utils/sessionMarkPrice.js";
import { applyStopLossToDayScanSimulationPayload } from "../utils/dayScanStopLoss.js";
import { getSamcoProfitPct, getSamcoStopLossPct } from "../samco/samcoRuntimeSettings.js";
import { validateDayScanDate } from "./buildDeepakDayScanPayload.js";
import {
  DayScanSimulationCache,
  truncateDayScanCandlesForIndex,
} from "./dayScanSimulationCache.js";
import type { ChartInterval } from "../utils/chartInterval.js";
import { readDeeppro4Simulation } from "./deeppro4Watch.js";
import { readDeeppro5Simulation, readDeeppro6Simulation } from "./deeppro5Watch.js";
import { replayDeeppro6Entries } from "../rules/deeppro6Replay.js";
import {
  parseDeeppro5Minutes,
  type Deeppro5Minutes,
} from "../rules/deeppro5Decision.js";
import {
  chartIntervalForDeeppro6Minutes,
  chartIntervalForSimulationVariant,
  simulationCacheVariant,
  dayScanStrategyForVariant,
  isFavourableSimulationVariant,
  parseDayScanSimulationVariant,
  watchlistForSimulationVariant,
  type DayScanSimulationRuleVariant,
  type DayScanSimulationVariant,
} from "./dayScanSimulationVariant.js";

function signalToSimulationSignal(
  date: string,
  signal: DeepakTradeSignal,
  strategy: DayScanStrategy,
  entry: SectorWatchlistEntry,
  symbolLabel: string,
): DayScanSimulationSignal {
  const exitReason =
    signal.exit?.exitReason ??
    (signal.exit?.targetHit ? "target" : null);
  const stopLossHit = signal.exit?.stopLossHit ?? false;

  return {
    date,
    strategy,
    side: signal.side,
    scenarioNumber: signal.scenarioNumber,
    scenarioKey: signal.scenarioKey,
    entryTimeIst: signal.timeIst,
    entryPrice: signal.price,
    exitTimeIst: signal.exit?.timeIst ?? null,
    exitPrice: signal.exit?.price ?? null,
    targetHit: signal.exit?.targetHit ?? false,
    profit: signal.exit?.profit ?? null,
    profitTarget: signal.profitTarget,
    bbMatchType: signal.bbMatchType,
    symbol: symbolLabel,
    tradingSymbol: entry.tradingSymbol,
    sector: entry.sector,
    exitReason,
    stopLossHit,
  };
}

function compareIstTime(left: string, right: string): number {
  return left.localeCompare(right);
}

function isTimeAtOrBefore(time: string, simulatedTimeIst: string): boolean {
  return compareIstTime(time, simulatedTimeIst) <= 0;
}

function sortSignals(signals: DayScanSimulationSignal[]): DayScanSimulationSignal[] {
  return [...signals].sort((left, right) => {
    const timeDiff = compareIstTime(left.entryTimeIst, right.entryTimeIst);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    const sectorDiff =
      getSectorRank(left.sector as SectorName) -
      getSectorRank(right.sector as SectorName);
    if (sectorDiff !== 0) {
      return sectorDiff;
    }
    const symbolDiff = left.tradingSymbol.localeCompare(right.tradingSymbol);
    if (symbolDiff !== 0) {
      return symbolDiff;
    }
    return left.strategy.localeCompare(right.strategy);
  });
}

function sortExits(exits: DayScanSimulationExit[]): DayScanSimulationExit[] {
  return [...exits].sort((left, right) => {
    const timeDiff = compareIstTime(left.exitTimeIst, right.exitTimeIst);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    const sectorDiff =
      getSectorRank(left.sector as SectorName) -
      getSectorRank(right.sector as SectorName);
    if (sectorDiff !== 0) {
      return sectorDiff;
    }
    return left.tradingSymbol.localeCompare(right.tradingSymbol);
  });
}

function buildSummary(
  entries: DayScanSimulationSignal[],
  exits: DayScanSimulationExit[],
  errors: DeepakDayScanError[],
  stocksScanned: number,
): DayScanSimulationSummary {
  const profits = exits
    .map((trade) => trade.profit)
    .filter((profit): profit is number => profit != null && Number.isFinite(profit));

  return {
    stocksScanned,
    stocksWithSignals: new Set(entries.map((entry) => entry.tradingSymbol)).size,
    entryCount: entries.length,
    exitCount: exits.length,
    openPositions: entries.length - exits.length,
    buyCount: entries.filter((entry) => entry.side === "BUY").length,
    sellCount: entries.filter((entry) => entry.side === "SELL").length,
    targetsHit: exits.filter((exit) => exit.targetHit).length,
    stopsHit: exits.filter((exit) => exit.stopLossHit).length,
    avgProfit:
      profits.length > 0
        ? profits.reduce((sum, profit) => sum + profit, 0) / profits.length
        : null,
    errorCount: errors.length,
  };
}

function appendDecisionSignals(
  signals: DayScanSimulationSignal[],
  decision: { signals: DeepakTradeSignal[] } | null,
  date: string,
  strategy: DayScanStrategy,
  entry: SectorWatchlistEntry,
  symbolLabel: string,
): void {
  if (!decision) {
    return;
  }
  for (const signal of decision.signals) {
    signals.push(
      signalToSimulationSignal(date, signal, strategy, entry, symbolLabel),
    );
  }
}

function evaluateRuleVariant(
  variant: DayScanSimulationRuleVariant,
  snapshots: ReturnType<typeof buildIndicatorSnapshots>,
  date: string,
  tradingSymbol: string,
  lookbackMinutes: Deeppro3LookbackMinutes,
): { signals: DeepakTradeSignal[] } | null {
  switch (variant) {
    case "deepak2":
      return evaluateDeepak2Decision(snapshots, date);
    case "deepak3":
      return evaluateDeepak3Decision(snapshots, date);
    case "watchParty":
      return evaluateDeepakWatchPartyDecision(snapshots, date);
    case "deeppro":
      return evaluateDeepproDecision(snapshots, date);
    case "deeppro1":
      return evaluateDeeppro1Decision(snapshots, date, {
        squareOffPct: getSamcoProfitPct(),
      });
    case "deeppro2":
      return evaluateDeeppro2Decision(snapshots, date, {
        squareOffPct: getSamcoProfitPct(),
      });
    case "deeppro3":
      return evaluateDeeppro3Decision(snapshots, date, {
        squareOffPct: getSamcoProfitPct(),
        lookbackMinutes,
      });
    case "deeppro4":
    case "deeppro5":
    case "deeppro6":
      return { signals: [] };
    case "rulePnb":
      return isRulePnbSymbol(tradingSymbol)
        ? evaluateRulePnbDecision(snapshots, date)
        : null;
    case "ruleSunpharma":
      return isRuleSunpharmaSymbol(tradingSymbol)
        ? evaluateRuleSunpharmaDecision(snapshots, date)
        : null;
    case "ruleLtm":
    case "ruleIcicigi":
    case "ruleTechm":
    case "ruleTvsmotor":
    case "rulePolicybzr":
      return isFavourableSimulationVariant(variant)
        ? evaluateFavourableSymbolDecision(variant, snapshots, date)
        : null;
    case "deepak":
    default:
      return evaluateDeepakDecision(snapshots, date);
  }
}

function evaluateSymbolAtIndex(
  entry: SectorWatchlistEntry,
  date: string,
  sessionIndex: number,
  cache: DayScanSimulationCache,
  variant: DayScanSimulationVariant,
  interval: ChartInterval,
  lookbackMinutes: Deeppro3LookbackMinutes,
  deeppro6?: {
    minutes: Deeppro5Minutes;
    profitPct: number;
    stopLossPct: number | null;
    simulatedTimeIst: string;
  },
): { signals: DayScanSimulationSignal[]; error: DeepakDayScanError | null } {
  const candles = cache.getCandles(date, entry.tradingSymbol, interval);
  const fetchError = cache.getSymbolError(date, entry.tradingSymbol, interval);

  if (fetchError) {
    return {
      signals: [],
      error: {
        tradingSymbol: entry.tradingSymbol,
        sector: entry.sector,
        error: fetchError,
      },
    };
  }

  if (!candles || candles.length === 0) {
    return {
      signals: [],
      error: {
        tradingSymbol: entry.tradingSymbol,
        sector: entry.sector,
        error: "No candle data available.",
      },
    };
  }

  const sessionCandles = cache.getSessionCandlesForSymbol(
    date,
    entry.tradingSymbol,
    interval,
  );
  const truncated = truncateDayScanCandlesForIndex(
    candles,
    date,
    sessionIndex,
    sessionCandles,
  );
  const snapshots = buildIndicatorSnapshots(truncated);
  const dashboardSymbol = cache.getResolvedSymbol(
    date,
    entry.tradingSymbol,
    interval,
  );

  if (!dashboardSymbol) {
    return {
      signals: [],
      error: {
        tradingSymbol: entry.tradingSymbol,
        sector: entry.sector,
        error: "Symbol metadata unavailable.",
      },
    };
  }

  const signals: DayScanSimulationSignal[] = [];

  if (variant === "deeppro6") {
    if (!deeppro6) {
      return { signals: [], error: null };
    }
    return {
      signals: replayDeeppro6Entries({
        date,
        snapshots,
        minutes: deeppro6.minutes,
        profitPct: deeppro6.profitPct,
        stopLossPct: deeppro6.stopLossPct,
        simulatedTimeIst: deeppro6.simulatedTimeIst,
        symbol: dashboardSymbol.symbol,
        tradingSymbol: entry.tradingSymbol,
        sector: entry.sector,
      }),
      error: null,
    };
  }

  if (variant === "all") {
    appendDecisionSignals(
      signals,
      evaluateDeepakDecision(snapshots, date),
      date,
      "deepak",
      entry,
      dashboardSymbol.symbol,
    );
    appendDecisionSignals(
      signals,
      evaluateDeepak2Decision(snapshots, date),
      date,
      "deepak-2",
      entry,
      dashboardSymbol.symbol,
    );
    appendDecisionSignals(
      signals,
      evaluateDeepakWatchPartyDecision(snapshots, date),
      date,
      "deepak-watch-party",
      entry,
      dashboardSymbol.symbol,
    );
  } else {
    appendDecisionSignals(
      signals,
      evaluateRuleVariant(variant, snapshots, date, entry.tradingSymbol, lookbackMinutes),
      date,
      dayScanStrategyForVariant(variant),
      entry,
      dashboardSymbol.symbol,
    );
  }

  return { signals, error: null };
}

async function computeDayScanSimulationFrame(input: {
  date: string;
  sessionIndex: number;
  cache: DayScanSimulationCache;
  variant: DayScanSimulationVariant;
  interval: ChartInterval;
  lookbackMinutes: Deeppro3LookbackMinutes;
  deeppro6?: {
    minutes: Deeppro5Minutes;
    profitPct: number;
    stopLossPct: number | null;
  };
}): Promise<DayScanSimulationPayload> {
  const { date, sessionIndex, cache, variant, interval, lookbackMinutes, deeppro6 } = input;
  const sessionCandleCount = cache.getSessionCandleCount(date, interval);
  const watchlist = watchlistForSimulationVariant(variant);

  const referenceSymbol =
    watchlist[0]?.tradingSymbol ?? cache.getWatchlist()[0]?.tradingSymbol ?? "";
  const sessionCandles =
    cache.getSessionCandlesForSymbol(date, referenceSymbol, interval) ?? [];
  const latestSessionCandle = sessionCandles[sessionIndex];
  const simulatedTimeIst = latestSessionCandle
    ? formatIstTime(latestSessionCandle.timestamp)
    : DAY_SCAN_SIMULATION.sessionStart;

  const results = await Promise.all(
    watchlist.map((entry) =>
      Promise.resolve().then(() =>
        evaluateSymbolAtIndex(
          entry,
          date,
          sessionIndex,
          cache,
          variant,
          interval,
          lookbackMinutes,
          deeppro6
            ? { ...deeppro6, simulatedTimeIst }
            : undefined,
        ),
      ),
    ),
  );

  const allSignals: DayScanSimulationSignal[] = [];
  const errors: DeepakDayScanError[] = [];

  for (const result of results) {
    allSignals.push(...result.signals);
    if (result.error) {
      errors.push(result.error);
    }
  }

  const entries = sortSignals(
    allSignals.filter((signal) =>
      isTimeAtOrBefore(signal.entryTimeIst, simulatedTimeIst),
    ),
  );

  const exits = sortExits(
    entries
      .filter(
        (signal) =>
          signal.exitTimeIst != null &&
          signal.exitPrice != null &&
          isTimeAtOrBefore(signal.exitTimeIst, simulatedTimeIst),
      )
      .map(
        (signal): DayScanSimulationExit => ({
          date: signal.date,
          strategy: signal.strategy,
          side: signal.side,
          scenarioNumber: signal.scenarioNumber,
          scenarioKey: signal.scenarioKey,
          tradingSymbol: signal.tradingSymbol,
          symbol: signal.symbol,
          sector: signal.sector,
          entryTimeIst: signal.entryTimeIst,
          entryPrice: signal.entryPrice,
          exitTimeIst: signal.exitTimeIst!,
          exitPrice: signal.exitPrice!,
          targetHit: signal.targetHit,
          profit: signal.profit,
          profitTarget: signal.profitTarget,
          bbMatchType: signal.bbMatchType,
          exitReason: signal.exitReason ?? (signal.targetHit ? "target" : null),
          stopLossHit: signal.stopLossHit ?? false,
        }),
      ),
  );

  const marks: DayScanSimulationMark[] = [];
  for (const entry of watchlist) {
    const candles = cache.getCandles(date, entry.tradingSymbol, interval);
    if (!candles || candles.length === 0) {
      continue;
    }
    const sessionCandles = cache.getSessionCandlesForSymbol(
      date,
      entry.tradingSymbol,
      interval,
    );
    const visibleSession = (sessionCandles ?? []).slice(0, sessionIndex + 1);
    const latest = visibleSession[visibleSession.length - 1];
    if (!latest) {
      continue;
    }
    marks.push({
      tradingSymbol: entry.tradingSymbol,
      price: candleMidPrice(latest),
      timeIst: formatIstTime(latest.timestamp),
    });
  }

  return {
    date,
    simulation: {
      sessionIndex,
      sessionCandleCount,
      simulatedTimeIst,
    },
    entries,
    exits,
    marks,
    errors,
    summary: buildSummary(entries, exits, errors, watchlist.length),
  };
}

export async function buildDayScanSimulationPayload(input: {
  date: string;
  sessionIndex: number;
  cache: DayScanSimulationCache;
  variant?: string | null;
  /** When true, re-fetch candles for the date (live IST-today growth). */
  refresh?: boolean;
  /** Deeppro3 window: last 1, 5, or 10 one-minute bars. */
  lookbackMinutes?: number | string;
  /** Deeppro4 live watch: start, stop, or read the in-memory book. */
  watch?: string | null;
  /** Deeppro5 candle size: 5, 10, or 15 minutes. */
  minutes?: number | string | null;
}): Promise<DayScanSimulationPayload> {
  const dateError = validateDayScanDate(input.date);
  if (dateError) {
    throw new Error(dateError);
  }

  if (!Number.isInteger(input.sessionIndex) || input.sessionIndex < 0) {
    throw new RangeError("sessionIndex must be a non-negative integer.");
  }

  const variant = parseDayScanSimulationVariant(input.variant);
  const todayKey = getIstTimeParts(new Date()).dateKey;
  const deeppro6Replay = variant === "deeppro6" && input.date !== todayKey;
  if (variant === "deeppro4") {
    const action =
      input.watch === "stop" ? "stop" : input.watch === "start" || input.refresh ? "start" : "read";
    return readDeeppro4Simulation({ date: input.date, action });
  }
  if ((variant === "deeppro5" || variant === "deeppro6") && !deeppro6Replay) {
    const action =
      input.watch === "stop" ? "stop" : input.watch === "start" || input.refresh ? "start" : "read";
    const read = variant === "deeppro6" ? readDeeppro6Simulation : readDeeppro5Simulation;
    return read({
      date: input.date,
      action,
      minutes: input.minutes,
    });
  }
  const lookbackMinutes = parseDeeppro3LookbackMinutes(input.lookbackMinutes);
  const deeppro6Minutes = parseDeeppro5Minutes(input.minutes);
  const profitPct = getSamcoProfitPct();
  const stopLossPct = getSamcoStopLossPct();
  const deeppro6 = deeppro6Replay
    ? { minutes: deeppro6Minutes, profitPct, stopLossPct }
    : undefined;
  const interval = deeppro6Replay
    ? chartIntervalForDeeppro6Minutes(deeppro6Minutes)
    : chartIntervalForSimulationVariant(variant);
  const cacheVariant = deeppro6Replay
    ? `deeppro6:${deeppro6Minutes}:${profitPct}:${stopLossPct ?? "off"}`
    : simulationCacheVariant(variant, lookbackMinutes);

  await input.cache.prefetch(input.date, {
    force: input.refresh === true,
    interval,
  });

  let sessionCandleCount = input.cache.getSessionCandleCount(input.date, interval);
  if (sessionCandleCount === 0) {
    const summary =
      input.cache.getPrefetchErrorSummary(input.date, interval) ??
      `No session candles found for ${input.date}.`;
    throw new Error(summary);
  }

  // Live today: if the client asks for a candle past the cached count, force one
  // refresh so a newly completed bar can extend the session.
  if (input.sessionIndex >= sessionCandleCount && input.refresh !== true) {
    const todayKey = getIstTimeParts(new Date()).dateKey;
    if (input.date === todayKey) {
      await input.cache.prefetch(input.date, { force: true, interval });
      sessionCandleCount = input.cache.getSessionCandleCount(input.date, interval);
    }
  }

  if (input.sessionIndex >= sessionCandleCount) {
    throw new RangeError(
      `sessionIndex ${input.sessionIndex} out of range (0–${sessionCandleCount - 1}).`,
    );
  }

  const payload = await input.cache.getOrBuildFrame(
    input.date,
    cacheVariant,
    input.sessionIndex,
    () =>
      computeDayScanSimulationFrame({
        date: input.date,
        sessionIndex: input.sessionIndex,
        cache: input.cache,
        variant,
        interval,
        lookbackMinutes,
        deeppro6,
      }),
  );

  const nextIndex = input.sessionIndex + 1;
  if (nextIndex < sessionCandleCount) {
    input.cache.ensureFrameCached(input.date, cacheVariant, nextIndex, () =>
      computeDayScanSimulationFrame({
        date: input.date,
        sessionIndex: nextIndex,
        cache: input.cache,
        variant,
        interval,
        lookbackMinutes,
        deeppro6,
      }),
    );
  }

  // Overlay Samco Trading stop-loss % after cache so SL setting changes
  // appear in EXIT SIGNAL without invalidating strategy frames.
  return applyStopLossToDayScanSimulationPayload(
    payload,
    getSamcoStopLossPct(),
  );
}

/** Full past-date Deeppro6 day, read from the 09:15 candle through the close. */
export async function buildDeeppro6PastDayScanPayload(input: {
  date: string;
  minutes?: number | string | null;
  cache: DayScanSimulationCache;
}): Promise<DeepakDayScanPayload> {
  const opened = await buildDayScanSimulationPayload({
    date: input.date,
    sessionIndex: 0,
    cache: input.cache,
    variant: "deeppro6",
    minutes: input.minutes,
  });
  const lastIndex = Math.max(0, opened.simulation.sessionCandleCount - 1);
  const frame =
    lastIndex === 0
      ? opened
      : await buildDayScanSimulationPayload({
          date: input.date,
          sessionIndex: lastIndex,
          cache: input.cache,
          variant: "deeppro6",
          minutes: input.minutes,
        });
  const minutes = parseDeeppro5Minutes(input.minutes);
  const trades = frame.entries;
  const profits = trades
    .map((trade) => trade.profit)
    .filter((profit): profit is number => profit != null);
  const summary: DeepakDayScanSummary = {
    stocksScanned: frame.summary.stocksScanned,
    stocksWithSignals: frame.summary.stocksWithSignals,
    totalSignals: trades.length,
    buyCount: frame.summary.buyCount,
    sellCount: frame.summary.sellCount,
    targetsHit: frame.summary.targetsHit,
    targetsMissed: trades.filter(
      (trade) => trade.exitTimeIst != null && !trade.targetHit,
    ).length,
    avgProfit:
      profits.length > 0
        ? profits.reduce((sum, profit) => sum + profit, 0) / profits.length
        : null,
    errorCount: frame.errors.length,
    stopsHit: frame.summary.stopsHit,
  };
  return {
    date: input.date,
    trades,
    errors: frame.errors,
    summary,
    runAt: new Date().toISOString(),
    deeppro6: {
      phase: "historical",
      elapsedMs: 0,
      windowMs: minutes * 3 * 60 * 1000,
      minutes,
      symbolCount: frame.summary.stocksScanned,
      sampledSymbols: frame.summary.stocksScanned,
      symbols: [],
      sampledNames: [],
      readingSymbols: [],
      activity: "candles",
      note: `Replayed from 09:15 IST through ${frame.simulation.simulatedTimeIst}. ${trades.length} entries.`,
    },
  };
}

export function validateDayScanSimulationDate(date: string): string | null {
  if (!isValidAnalysisDate(date)) {
    return "Invalid date format. Use YYYY-MM-DD.";
  }
  return null;
}
