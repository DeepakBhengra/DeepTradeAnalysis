import {
  resolveDashboardSymbol,
  type DashboardSymbolConfig,
} from "../config.js";
import { fetchPnbCandles } from "../data/pnbFeed.js";
import { buildIndicatorSnapshots } from "../indicators/compute.js";
import {
  kiteIntervalForBbProximity,
  type BbProximityMinutes,
} from "../rules/bbProximityInterval.js";
import { scanBbProximity } from "../rules/bbProximityScan.js";
import type { BbProximityReport } from "../types.js";
import { getIstTimeParts } from "../utils/marketTime.js";

export async function buildBbProximityReport(input: {
  dashboardSymbol?: DashboardSymbolConfig;
  symbol?: string;
  analysisDate?: string;
  minutes: BbProximityMinutes;
  throughTimeIst?: string;
}): Promise<BbProximityReport | null> {
  const dashboardSymbol =
    input.dashboardSymbol ?? resolveDashboardSymbol(input.symbol);
  const candles = await fetchPnbCandles({
    symbol: dashboardSymbol.tradingSymbol,
    exchange: dashboardSymbol.exchange,
    segment: dashboardSymbol.segment,
    analysisDate: input.analysisDate,
    interval: input.minutes === 5 ? "5m" : "15m",
    historicalInterval: kiteIntervalForBbProximity(input.minutes),
  });

  if (candles.length === 0) {
    return null;
  }

  const dateKey =
    input.analysisDate ??
    getIstTimeParts(candles[candles.length - 1]!.timestamp).dateKey;
  return scanBbProximity(buildIndicatorSnapshots(candles), dateKey, {
    intervalMinutes: input.minutes,
    throughTimeIst: input.throughTimeIst,
  });
}
