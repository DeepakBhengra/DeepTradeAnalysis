import { config } from "../config.js";
import type {
  DeepakBbMatchType,
  DeepakDecisionResult,
  DeepakTradeSignal,
  IndicatorSnapshot,
} from "../types.js";
import {
  formatIstTime,
  getIstTimeParts,
  isWithinIstSessionWindow,
  parseHmToMinutes,
} from "../utils/marketTime.js";
import { classifyBbBottomMatch, classifyBbTopMatch } from "./bollingerUtils.js";

export type Deeppro3Side = "BUY" | "SELL";
export type Deeppro3TouchSide = "BID" | "OFFER";

export interface Deeppro3EvaluateOptions {
  /** Override squareOffPct (mid-price favourable move %). */
  squareOffPct?: number;
}

export interface Deeppro3TouchCounts {
  bid: number;
  offer: number;
}

export interface Deeppro3WindowAssessment {
  /** True once both the 09:15 and 10:15 candles are present. */
  ready: boolean;
  side: Deeppro3Side | null;
  firstClose: number | null;
  lastClose: number | null;
  climbing: boolean;
  falling: boolean;
  /** Stock-vs-after graph: touches that already have a later price. */
  stockAfter: Deeppro3TouchCounts;
  /** Stock-vs-IST-time graph: every BID/OFFER touch in the window. */
  stockTime: Deeppro3TouchCounts;
  bbUpper: number;
  bbLower: number;
  bbMatchType: DeepakBbMatchType;
  entryTimeIst: string | null;
  entryPrice: number | null;
}

export interface Deeppro3Exit {
  timeIst: string;
  price: number;
  targetHit: boolean;
  profitPct: number;
  squareOffPct: number;
  exitReason: "target" | "breakeven" | "eod";
  breakevenArmPct?: number;
}

export interface Deeppro3Signal {
  side: Deeppro3Side;
  rule: "deeppro3";
  dateKey: string;
  timeIst: string;
  scenarioKey: "buy_morning" | "sell_morning";
  price: number;
  squareOffPct: number;
  bbMatchType: DeepakBbMatchType;
  exit: Deeppro3Exit | null;
  reasons: string[];
}

export interface Deeppro3ScanResult {
  dateKey: string;
  rule: "deeppro3";
  windowStart: string;
  windowEnd: string;
  signals: Deeppro3Signal[];
}

/**
 * A 15m bar touches BID when price reaches farther below the open than above it,
 * and OFFER when the upper reach is larger. Equal reaches are not a touch.
 * Day scan has no stored order-book depth, so this is the per-bar stand-in for
 * a highest-qty bid/offer touch on the live graphs.
 */
export function candleTouchSide(
  snapshot: Pick<IndicatorSnapshot, "open" | "high" | "low">,
): Deeppro3TouchSide | null {
  const bidReach = snapshot.open - snapshot.low;
  const offerReach = snapshot.high - snapshot.open;
  if (!Number.isFinite(bidReach) || !Number.isFinite(offerReach)) {
    return null;
  }
  if (bidReach > offerReach) {
    return "BID";
  }
  if (offerReach > bidReach) {
    return "OFFER";
  }
  return null;
}

function emptyCounts(): Deeppro3TouchCounts {
  return { bid: 0, offer: 0 };
}

function addCount(counts: Deeppro3TouchCounts, side: Deeppro3TouchSide): void {
  if (side === "BID") {
    counts.bid += 1;
  } else {
    counts.offer += 1;
  }
}

function midPrice(snapshot: IndicatorSnapshot): number {
  return (snapshot.high + snapshot.low) / 2;
}

function favourableMovePct(
  side: Deeppro3Side,
  entryMid: number,
  exitMid: number,
): number {
  return side === "SELL"
    ? ((entryMid - exitMid) / entryMid) * 100
    : ((exitMid - entryMid) / entryMid) * 100;
}

function isBackToEntryPrice(
  side: Deeppro3Side,
  entryMid: number,
  exitMid: number,
): boolean {
  return side === "BUY" ? exitMid <= entryMid : exitMid >= entryMid;
}

function sameDay(snapshot: IndicatorSnapshot, dateKey: string): boolean {
  return getIstTimeParts(snapshot.timestamp).dateKey === dateKey;
}

function inClockWindow(snapshot: IndicatorSnapshot, start: string, end: string): boolean {
  const minutes = getIstTimeParts(snapshot.timestamp).minutesOfDay;
  return minutes >= parseHmToMinutes(start) && minutes <= parseHmToMinutes(end);
}

function emptyAssessment(): Deeppro3WindowAssessment {
  return {
    ready: false,
    side: null,
    firstClose: null,
    lastClose: null,
    climbing: false,
    falling: false,
    stockAfter: emptyCounts(),
    stockTime: emptyCounts(),
    bbUpper: 0,
    bbLower: 0,
    bbMatchType: "close",
    entryTimeIst: null,
    entryPrice: null,
  };
}

export function assessDeeppro3Window(
  snapshots: IndicatorSnapshot[],
  dateKey: string,
  windowStart: string = config.deeppro3.windowStart,
  windowEnd: string = config.deeppro3.windowEnd,
): Deeppro3WindowAssessment {
  const day = snapshots
    .filter((snapshot) => sameDay(snapshot, dateKey))
    .sort((left, right) => left.timestamp.getTime() - right.timestamp.getTime());
  const windowBars = day.filter((snapshot) =>
    inClockWindow(snapshot, windowStart, windowEnd),
  );
  const hasStart = windowBars.some(
    (snapshot) => formatIstTime(snapshot.timestamp) === windowStart,
  );
  const endBar = [...windowBars]
    .reverse()
    .find((snapshot) => formatIstTime(snapshot.timestamp) === windowEnd);
  if (!hasStart || !endBar || windowBars.length < 2) {
    return emptyAssessment();
  }

  const assessment = emptyAssessment();
  assessment.ready = true;
  assessment.firstClose = windowBars[0]!.close;
  assessment.lastClose = windowBars[windowBars.length - 1]!.close;
  assessment.climbing = assessment.lastClose > assessment.firstClose;
  assessment.falling = assessment.lastClose < assessment.firstClose;
  assessment.entryTimeIst = windowEnd;
  assessment.entryPrice = midPrice(endBar);

  let upperCrossed = false;
  let lowerCrossed = false;

  for (const bar of windowBars) {
    const { upper, lower } = bar.bollinger;
    if (Number.isFinite(upper) && Number.isFinite(lower) && Number.isFinite(bar.close)) {
      const top = classifyBbTopMatch(upper, bar.high, bar.close);
      const bottom = classifyBbBottomMatch(lower, bar.low, bar.close);
      if (top) {
        assessment.bbUpper += 1;
        upperCrossed = upperCrossed || top === "crossed";
      }
      if (bottom) {
        assessment.bbLower += 1;
        lowerCrossed = lowerCrossed || bottom === "crossed";
      }
    }

    const side = candleTouchSide(bar);
    if (!side) {
      continue;
    }
    addCount(assessment.stockTime, side);
    const next = day.find((snapshot) => snapshot.timestamp.getTime() > bar.timestamp.getTime());
    if (next) {
      addCount(assessment.stockAfter, side);
    }
  }

  const afterBidLeads = assessment.stockAfter.bid > assessment.stockAfter.offer;
  const afterOfferLeads = assessment.stockAfter.offer > assessment.stockAfter.bid;
  const timeBidLeads = assessment.stockTime.bid > assessment.stockTime.offer;
  const timeOfferLeads = assessment.stockTime.offer > assessment.stockTime.bid;
  const upperLeads = assessment.bbUpper > assessment.bbLower;
  const lowerLeads = assessment.bbLower > assessment.bbUpper;

  if (afterBidLeads && upperLeads && assessment.climbing && timeBidLeads) {
    assessment.side = "BUY";
    assessment.bbMatchType = upperCrossed ? "crossed" : "close";
  } else if (afterOfferLeads && lowerLeads && assessment.falling && timeOfferLeads) {
    assessment.side = "SELL";
    assessment.bbMatchType = lowerCrossed ? "crossed" : "close";
  }

  return assessment;
}

function reasonText(assessment: Deeppro3WindowAssessment): string {
  const path =
    assessment.firstClose != null && assessment.lastClose != null
      ? `${assessment.firstClose.toFixed(2)}→${assessment.lastClose.toFixed(2)}`
      : "—";
  const direction = assessment.climbing
    ? "climbing"
    : assessment.falling
      ? "falling"
      : "flat";
  const side = assessment.side ?? "no trade";
  return (
    `Deeppro3 ${side} 09:15–10:15: stock-vs-after BID ${assessment.stockAfter.bid} / OFFER ${assessment.stockAfter.offer}; ` +
    `BB upper ${assessment.bbUpper} / lower ${assessment.bbLower}; ` +
    `stock-vs-time ${direction} ${path} with BID ${assessment.stockTime.bid} / OFFER ${assessment.stockTime.offer}`
  );
}

function exitReasonText(exit: Deeppro3Exit, breakevenArmPct: number): string {
  switch (exit.exitReason) {
    case "breakeven":
      return `Breakeven exit at ${exit.timeIst}: armed after ${breakevenArmPct}% then mid returned to entry (P&L ${exit.profitPct.toFixed(2)}%)`;
    case "eod":
      return `Forced exit at ${exit.timeIst}: still open at 15:00 (P&L ${exit.profitPct.toFixed(2)}%)`;
    case "target":
    default:
      return `Square-off hit ${exit.profitPct.toFixed(2)}% at ${exit.timeIst} (target ${exit.squareOffPct}%)`;
  }
}

function resolveSquareOffPct(options?: Deeppro3EvaluateOptions): number {
  const override = options?.squareOffPct;
  if (override != null && Number.isFinite(override) && override > 0) {
    return override;
  }
  return config.deeppro3.squareOffPct;
}

export function simulateDeeppro3Exit(
  snapshots: IndicatorSnapshot[],
  dateKey: string,
  entryIndex: number,
  side: Deeppro3Side,
  entryMid: number,
  squareOffPct: number,
): Deeppro3Exit | null {
  const { sessionStart, sessionEnd, forceExitIst, breakevenArmPct } = config.deeppro3;
  let armedForBreakeven = false;

  for (let index = entryIndex + 1; index < snapshots.length; index += 1) {
    const snap = snapshots[index];
    if (!snap || !sameDay(snap, dateKey)) {
      continue;
    }
    if (!isWithinIstSessionWindow(snap.timestamp, sessionStart, sessionEnd)) {
      continue;
    }
    const timeIst = formatIstTime(snap.timestamp);
    const exitMid = midPrice(snap);
    const movePct = favourableMovePct(side, entryMid, exitMid);

    if (movePct >= squareOffPct) {
      return {
        timeIst,
        price: exitMid,
        targetHit: true,
        profitPct: movePct,
        squareOffPct,
        exitReason: "target",
      };
    }
    if (armedForBreakeven && isBackToEntryPrice(side, entryMid, exitMid)) {
      return {
        timeIst,
        price: exitMid,
        targetHit: false,
        profitPct: movePct,
        squareOffPct,
        exitReason: "breakeven",
        breakevenArmPct,
      };
    }
    if (parseHmToMinutes(timeIst) >= parseHmToMinutes(forceExitIst)) {
      return {
        timeIst,
        price: exitMid,
        targetHit: false,
        profitPct: movePct,
        squareOffPct,
        exitReason: "eod",
      };
    }
    if (movePct >= breakevenArmPct) {
      armedForBreakeven = true;
    }
  }

  return null;
}

export function evaluateDeeppro3Day(
  snapshots: IndicatorSnapshot[],
  dateKey: string,
  options?: Deeppro3EvaluateOptions,
): Deeppro3ScanResult {
  const { windowStart, windowEnd } = config.deeppro3;
  const squareOffPct = resolveSquareOffPct(options);
  const assessment = assessDeeppro3Window(snapshots, dateKey, windowStart, windowEnd);
  const empty: Deeppro3ScanResult = {
    dateKey,
    rule: "deeppro3",
    windowStart,
    windowEnd,
    signals: [],
  };
  if (!assessment.side || assessment.entryPrice == null || !assessment.entryTimeIst) {
    return empty;
  }

  const entryIndex = snapshots.findIndex(
    (snapshot) =>
      sameDay(snapshot, dateKey) &&
      formatIstTime(snapshot.timestamp) === assessment.entryTimeIst,
  );
  const exit =
    entryIndex >= 0
      ? simulateDeeppro3Exit(
          snapshots,
          dateKey,
          entryIndex,
          assessment.side,
          assessment.entryPrice,
          squareOffPct,
        )
      : null;
  const entryReason = reasonText(assessment);
  const reasons = exit
    ? [entryReason, exitReasonText(exit, config.deeppro3.breakevenArmPct)]
    : [entryReason];

  return {
    ...empty,
    signals: [
      {
        side: assessment.side,
        rule: "deeppro3",
        dateKey,
        timeIst: assessment.entryTimeIst,
        scenarioKey: assessment.side === "BUY" ? "buy_morning" : "sell_morning",
        price: assessment.entryPrice,
        squareOffPct,
        bbMatchType: assessment.bbMatchType,
        exit,
        reasons,
      },
    ],
  };
}

export function deeppro3SignalToTradeSignal(signal: Deeppro3Signal): DeepakTradeSignal {
  return {
    side: signal.side,
    scenarioKey:
      signal.side === "BUY" ? "deeppro3 buy morning" : "deeppro3 sell morning",
    scenarioNumber: 1,
    timeIst: signal.timeIst,
    price: signal.price,
    bbMatchType: signal.bbMatchType,
    profitTarget: signal.squareOffPct,
    exit: signal.exit
      ? {
          timeIst: signal.exit.timeIst,
          price: signal.exit.price,
          targetHit: signal.exit.targetHit,
          profit: signal.exit.profitPct,
          profitTarget: signal.squareOffPct,
          exitReason: signal.exit.exitReason,
        }
      : null,
  };
}

export function evaluateDeeppro3Decision(
  snapshots: IndicatorSnapshot[],
  dateKey: string,
  options?: Deeppro3EvaluateOptions,
): DeepakDecisionResult | null {
  const day = evaluateDeeppro3Day(snapshots, dateKey, options);
  if (day.signals.length === 0) {
    return null;
  }
  const tradeSignals = day.signals.map(deeppro3SignalToTradeSignal);
  const lastSignal = tradeSignals[tradeSignals.length - 1];
  if (!lastSignal) {
    return null;
  }
  const lastSnapshot =
    [...snapshots].reverse().find((snapshot) => sameDay(snapshot, dateKey)) ?? null;
  if (!lastSnapshot) {
    return null;
  }
  return {
    dateKey,
    decision: lastSignal.side,
    activeScenario: lastSignal.scenarioKey,
    scenarioTrail: tradeSignals.map((signal) => ({
      scenarioKey: signal.scenarioKey,
      timeIst: signal.timeIst,
      bbMatchType: signal.bbMatchType,
    })),
    signals: tradeSignals,
    reasons: day.signals.flatMap((signal) => signal.reasons),
    snapshot: lastSnapshot,
  };
}
