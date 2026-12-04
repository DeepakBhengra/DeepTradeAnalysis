import { config, resolveDashboardSymbol } from "../config.js";
import { fetchPnbCandles } from "../data/pnbFeed.js";
import { buildIndicatorSnapshots } from "../indicators/compute.js";
import {
  deeppro3SignalToTradeSignal,
  evaluateDeeppro3Day,
  parseDeeppro3LookbackMinutes,
  type Deeppro3LookbackMinutes,
} from "../rules/deeppro3Decision.js";
import {
  getSectorRank,
  SECTOR_WATCHLIST,
  type SectorName,
  type SectorWatchlistEntry,
} from "../symbols/sectorWatchlist.js";
import type {
  DeepakDayScanError,
  DeepakDayScanPayload,
  DeepakDayScanSummary,
  DeepakDayScanTrade,
} from "../types.js";
import { formatUnknownError } from "../utils/formatError.js";
import {
  applyStopLossExitsToTrades,
  sessionMarkBarsFromSnapshots,
} from "../utils/dayScanStopLoss.js";
import { withOpenTradeMarkPrices } from "../utils/sessionMarkPrice.js";
import { getSamcoProfitPct, getSamcoStopLossPct } from "../samco/samcoRuntimeSettings.js";
import { validateDayScanDate } from "./buildDeepakDayScanPayload.js";
import { runBatchedSectorScan, withDayScanSymbolTimeout } from "./runBatchedSectorScan.js";

function buildSummary(
  trades: DeepakDayScanTrade[],
  errors: DeepakDayScanError[],
  stocksScanned: number,
): DeepakDayScanSummary {
  const stocksWithSignals = new Set(trades.map((trade) => trade.tradingSymbol)).size;
  const profits = trades
    .map((trade) => trade.profit)
    .filter((profit): profit is number => profit != null);
  const targetsHit = trades.filter((trade) => trade.targetHit).length;

  return {
    stocksScanned,
    stocksWithSignals,
    totalSignals: trades.length,
    buyCount: trades.filter((trade) => trade.side === "BUY").length,
    sellCount: trades.filter((trade) => trade.side === "SELL").length,
    targetsHit,
    targetsMissed: trades.length - targetsHit,
    avgProfit:
      profits.length > 0
        ? profits.reduce((sum, value) => sum + value, 0) / profits.length
        : null,
    errorCount: errors.length,
    stopsHit: trades.filter(
      (trade) => trade.stopLossHit || trade.exitReason === "stop_loss",
    ).length,
  };
}

function sortTrades(trades: DeepakDayScanTrade[]): DeepakDayScanTrade[] {
  return [...trades].sort((left, right) => {
    const sectorDiff =
      getSectorRank(left.sector as SectorName) - getSectorRank(right.sector as SectorName);
    if (sectorDiff !== 0) {
      return sectorDiff;
    }
    const symbolDiff = left.tradingSymbol.localeCompare(right.tradingSymbol);
    if (symbolDiff !== 0) {
      return symbolDiff;
    }
    return left.entryTimeIst.localeCompare(right.entryTimeIst);
  });
}

async function scanSymbol(
  entry: SectorWatchlistEntry,
  date: string,
  lookbackMinutes: Deeppro3LookbackMinutes,
): Promise<{ trades: DeepakDayScanTrade[]; error: DeepakDayScanError | null }> {
  try {
    const dashboardSymbol = resolveDashboardSymbol(entry.tradingSymbol);
    const candles = await withDayScanSymbolTimeout(
      fetchPnbCandles({
        symbol: dashboardSymbol.tradingSymbol,
        exchange: dashboardSymbol.exchange,
        segment: dashboardSymbol.segment,
        fromDate: date,
        toDate: date,
        interval: "15m",
        kiteRetries: config.dayScanKiteRetries,
      }),
      entry.tradingSymbol,
    );
    const snapshots = buildIndicatorSnapshots(candles);
    const day = evaluateDeeppro3Day(snapshots, date, {
      squareOffPct: getSamcoProfitPct(),
      lookbackMinutes,
    });

    return {
      trades: applyStopLossExitsToTrades(
        withOpenTradeMarkPrices(
          day.signals.map((signal) => {
            const tradeSignal = deeppro3SignalToTradeSignal(signal);
            return {
              date,
              side: tradeSignal.side,
              scenarioNumber: tradeSignal.scenarioNumber,
              scenarioKey: tradeSignal.scenarioKey,
              entryTimeIst: tradeSignal.timeIst,
              entryPrice: tradeSignal.price,
              exitTimeIst: tradeSignal.exit?.timeIst ?? null,
              exitPrice: tradeSignal.exit?.price ?? null,
              targetHit: tradeSignal.exit?.targetHit ?? false,
              profit: tradeSignal.exit?.profit ?? null,
              profitTarget: tradeSignal.profitTarget,
              bbMatchType: tradeSignal.bbMatchType,
              exitReason: tradeSignal.exit?.exitReason ?? null,
              symbol: dashboardSymbol.symbol,
              tradingSymbol: dashboardSymbol.tradingSymbol,
              sector: entry.sector,
            };
          }),
          snapshots,
          date,
        ),
        sessionMarkBarsFromSnapshots(snapshots, date),
        getSamcoStopLossPct(),
      ),
      error: null,
    };
  } catch (error) {
    return {
      trades: [],
      error: {
        tradingSymbol: entry.tradingSymbol,
        sector: entry.sector,
        error: formatUnknownError(error),
      },
    };
  }
}

/**
 * Day Scan for Deeppro3 — last 1, 5, or 10 one-minute bars, BID/OFFER touches,
 * BB proximity, and rise/fall, on the full sector watchlist.
 */
export async function buildDeeppro3DayScanPayload(input: {
  date: string;
  lookbackMinutes?: number | string;
}): Promise<DeepakDayScanPayload> {
  const dateError = validateDayScanDate(input.date);
  if (dateError) {
    throw new Error(dateError);
  }

  const trades: DeepakDayScanTrade[] = [];
  const errors: DeepakDayScanError[] = [];

  const lookbackMinutes = parseDeeppro3LookbackMinutes(input.lookbackMinutes);
  const { results, skippedEntries, abortReason } = await runBatchedSectorScan({
    entries: SECTOR_WATCHLIST,
    label: "deeppro3-day-scan",
    scan: (entry) => scanSymbol(entry, input.date, lookbackMinutes),
    resolveError: (result) => result.error?.error ?? null,
  });

  for (const result of results) {
    trades.push(...result.trades);
    if (result.error) {
      errors.push(result.error);
    }
  }

  if (skippedEntries.length > 0 && abortReason) {
    for (const entry of skippedEntries) {
      errors.push({
        tradingSymbol: entry.tradingSymbol,
        sector: entry.sector,
        error: `${abortReason} (scan stopped early)`,
      });
    }
  }

  const sortedTrades = sortTrades(trades);

  return {
    date: input.date,
    trades: sortedTrades,
    errors,
    summary: buildSummary(sortedTrades, errors, SECTOR_WATCHLIST.length),
    runAt: new Date().toISOString(),
  };
}
