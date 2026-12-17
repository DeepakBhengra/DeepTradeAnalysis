/**
 * Past-date Deeppro6. The session is the stored candles from 09:15 IST.
 * Each window is the next three candles of the selected size. A stock that
 * has just triggered stays out through the next 15 minutes. Profit % and stop-loss % close
 * the trade on a later candle.
 */

import { DAY_SCAN_SIMULATION } from "../config.js";
import type {
  DayScanSimulationSignal,
  IndicatorSnapshot,
} from "../types.js";
import { formatIstTime, isWithinAnalysisDayDisplay } from "../utils/marketTime.js";
import { isStopLossHit } from "../utils/stopLossPct.js";
import type { Deeppro5Candle, Deeppro5Minutes } from "./deeppro5Decision.js";
import {
  DEEPPRO6_REPEAT_COOLDOWN_MS,
  DEEPPRO6_RUN_LENGTH,
  evaluateDeeppro6,
} from "./deeppro6Decision.js";

interface ReplayExit {
  timeIst: string;
  price: number;
  targetHit: boolean;
  stopLossHit: boolean;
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

function toCandle(snapshot: IndicatorSnapshot): Deeppro5Candle {
  return {
    openMs: snapshot.timestamp.getTime(),
    open: snapshot.open,
    high: snapshot.high,
    low: snapshot.low,
    close: snapshot.close,
    bbUpper: snapshot.bollinger.upper,
    bbLower: snapshot.bollinger.lower,
  };
}

function findReplayExit(
  side: "BUY" | "SELL",
  entryPrice: number,
  entryAtMs: number,
  session: IndicatorSnapshot[],
  profitPct: number,
  stopLossPct: number | null,
  simulatedTimeIst: string,
): ReplayExit | null {
  for (const bar of session) {
    if (bar.timestamp.getTime() <= entryAtMs) {
      continue;
    }
    const price = bar.close;
    if (!Number.isFinite(price)) {
      continue;
    }
    const stopped = isStopLossHit(side, entryPrice, price, stopLossPct);
    const target = favourableHit(side, entryPrice, price, profitPct);
    if (!stopped && !target) {
      continue;
    }
    const timeIst = formatIstTime(bar.timestamp);
    if (timeIst.localeCompare(simulatedTimeIst) > 0) {
      return null;
    }
    return {
      timeIst,
      price,
      targetHit: target && !stopped,
      stopLossHit: stopped,
    };
  }
  return null;
}

export function replayDeeppro6Entries(input: {
  date: string;
  snapshots: IndicatorSnapshot[];
  minutes: Deeppro5Minutes;
  profitPct: number;
  stopLossPct: number | null;
  /** Candles after this clock stay out of the frame, so playback can begin at 09:15. */
  simulatedTimeIst: string;
  symbol: string;
  tradingSymbol: string;
  sector: string;
}): DayScanSimulationSignal[] {
  const session = input.snapshots.filter((snapshot) =>
    isWithinAnalysisDayDisplay(
      snapshot.timestamp,
      input.date,
      DAY_SCAN_SIMULATION.sessionStart,
      DAY_SCAN_SIMULATION.sessionEnd,
    ),
  );
  if (session.length < DEEPPRO6_RUN_LENGTH) {
    return [];
  }

  const intervalMs = input.minutes * 60 * 1000;
  const windowMs = intervalMs * DEEPPRO6_RUN_LENGTH;
  const byOpen = new Map(
    session.map((snapshot) => [snapshot.timestamp.getTime(), snapshot]),
  );
  const firstOpen = session[0]?.timestamp.getTime();
  const lastOpen = session[session.length - 1]?.timestamp.getTime();
  if (firstOpen == null || lastOpen == null) {
    return [];
  }

  const signals: DayScanSimulationSignal[] = [];
  let lastEntryMs: number | null = null;
  let windowNumber = 0;

  for (let open = firstOpen; open <= lastOpen; open += windowMs) {
    const bars = Array.from({ length: DEEPPRO6_RUN_LENGTH }, (_, step) =>
      byOpen.get(open + step * intervalMs),
    );
    if (bars.some((bar) => bar == null)) {
      continue;
    }
    const window = bars as IndicatorSnapshot[];
    windowNumber += 1;
    const decision = evaluateDeeppro6({
      candles: window.map(toCandle),
      minutes: input.minutes,
      windowComplete: true,
    });
    if (decision.side == null || decision.matchType == null) {
      continue;
    }
    const entryBar = window[DEEPPRO6_RUN_LENGTH - 1];
    if (!entryBar) {
      continue;
    }
    const entryAtMs = entryBar.timestamp.getTime();
    const entryTimeIst = formatIstTime(entryBar.timestamp);
    if (entryTimeIst.localeCompare(input.simulatedTimeIst) > 0) {
      continue;
    }
    if (
      lastEntryMs != null &&
      entryAtMs - lastEntryMs <= DEEPPRO6_REPEAT_COOLDOWN_MS
    ) {
      continue;
    }
    lastEntryMs = entryAtMs;
    const entryPrice = entryBar.close;
    const exit = findReplayExit(
      decision.side,
      entryPrice,
      entryAtMs,
      session,
      input.profitPct,
      input.stopLossPct,
      input.simulatedTimeIst,
    );
    const profitTarget =
      input.profitPct > 0 ? (entryPrice * input.profitPct) / 100 : 0;
    signals.push({
      date: input.date,
      strategy: "deeppro6",
      side: decision.side,
      scenarioNumber: windowNumber,
      scenarioKey: `deeppro6 ${decision.side === "BUY" ? "buy" : "sell"} ${input.minutes}m`,
      entryTimeIst,
      entryPrice,
      exitTimeIst: exit?.timeIst ?? null,
      exitPrice: exit?.price ?? null,
      targetHit: exit?.targetHit ?? false,
      profit: exit
        ? roundTripProfit(decision.side, entryPrice, exit.price)
        : null,
      profitTarget,
      bbMatchType: decision.matchType,
      symbol: input.symbol,
      tradingSymbol: input.tradingSymbol,
      sector: input.sector,
      exitReason: exit ? (exit.stopLossHit ? "stop_loss" : "target") : null,
      stopLossHit: exit?.stopLossHit ?? false,
      confidenceFactors: [decision.reason],
    });
  }

  return signals;
}
