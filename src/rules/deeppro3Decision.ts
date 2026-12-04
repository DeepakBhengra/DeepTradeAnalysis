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

export const DEEPPRO3_LOOKBACK_OPTIONS = [1, 5, 10] as const;
export type Deeppro3LookbackMinutes = (typeof DEEPPRO3_LOOKBACK_OPTIONS)[number];
export const DEEPPRO3_DEFAULT_LOOKBACK: Deeppro3LookbackMinutes = 5;

export type Deeppro3ScenarioKey =
  | "buy_1m"
  | "sell_1m"
  | "buy_5m"
  | "sell_5m"
  | "buy_10m"
  | "sell_10m";

export function parseDeeppro3LookbackMinutes(
  value: unknown,
): Deeppro3LookbackMinutes {
  const parsed = typeof value === "number" ? value : Number(value);
  if (parsed === 1 || parsed === 5 || parsed === 10) {
    return parsed;
  }
  return DEEPPRO3_DEFAULT_LOOKBACK;
}

export function deeppro3ScenarioKey(
  side: Deeppro3Side,
  lookbackMinutes: Deeppro3LookbackMinutes,
): Deeppro3ScenarioKey {
  return `${side === "BUY" ? "buy" : "sell"}_${lookbackMinutes}m`;
}

export interface Deeppro3EvaluateOptions {
  /** Override squareOffPct (mid-price favourable move %). */
  squareOffPct?: number;
  /** Last 1, 5, or 10 one-minute bars. Defaults to 5. */
  lookbackMinutes?: Deeppro3LookbackMinutes;
}

export interface Deeppro3TouchCounts {
  bid: number;
  offer: number;
}

export interface Deeppro3WindowAssessment {
  /** True when every 1-minute bar in the selected window is present. */
  ready: boolean;
  windowStartIst: string | null;
  windowEndIst: string | null;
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
  scenarioKey: Deeppro3ScenarioKey;
  lookbackMinutes: Deeppro3LookbackMinutes;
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

function minutesToHm(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function emptyAssessment(): Deeppro3WindowAssessment {
  return {
    ready: false,
    windowStartIst: null,
    windowEndIst: null,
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
  asOf?: IndicatorSnapshot,
  lookbackMinutes: Deeppro3LookbackMinutes = DEEPPRO3_DEFAULT_LOOKBACK,
): Deeppro3WindowAssessment {
  const endBarCandidate = asOf;
  const endStamp = endBarCandidate?.timestamp.getTime();
  const day = snapshots
    .filter((snapshot) => sameDay(snapshot, dateKey))
    .filter((snapshot) =>
      isWithinIstSessionWindow(
        snapshot.timestamp,
        config.deeppro3.sessionStart,
        config.deeppro3.sessionEnd,
      ),
    )
    .filter((snapshot) => endStamp == null || snapshot.timestamp.getTime() <= endStamp)
    .sort((left, right) => left.timestamp.getTime() - right.timestamp.getTime());
  const endBar = endBarCandidate ?? day[day.length - 1];
  if (!endBar) {
    return emptyAssessment();
  }

  const lookback = parseDeeppro3LookbackMinutes(lookbackMinutes);
  const barMinutes = config.deeppro3.barMinutes;
  const barCount = lookback / barMinutes;
  const endMinutes = getIstTimeParts(endBar.timestamp).minutesOfDay;
  const startMinutes = endMinutes - (barCount - 1) * barMinutes;
  if (startMinutes < parseHmToMinutes(config.deeppro3.sessionStart)) {
    return emptyAssessment();
  }

  const expectedTimes: string[] = [];
  for (
    let minutes = startMinutes;
    minutes <= endMinutes;
    minutes += barMinutes
  ) {
    expectedTimes.push(minutesToHm(minutes));
  }
  const byTime = new Map(day.map((snapshot) => [formatIstTime(snapshot.timestamp), snapshot]));
  const windowBars: IndicatorSnapshot[] = [];
  for (const timeIst of expectedTimes) {
    const bar = byTime.get(timeIst);
    if (!bar) {
      return emptyAssessment();
    }
    windowBars.push(bar);
  }

  const assessment = emptyAssessment();
  assessment.ready = true;
  assessment.windowStartIst = expectedTimes[0] ?? null;
  assessment.windowEndIst = expectedTimes[expectedTimes.length - 1] ?? null;
  const singleBar = windowBars.length === 1;
  const onlyBar = windowBars[0]!;
  assessment.firstClose = onlyBar.close;
  assessment.lastClose = windowBars[windowBars.length - 1]!.close;
  assessment.climbing = singleBar
    ? onlyBar.close > onlyBar.open
    : assessment.lastClose > assessment.firstClose;
  assessment.falling = singleBar
    ? onlyBar.close < onlyBar.open
    : assessment.lastClose < assessment.firstClose;
  assessment.entryTimeIst = assessment.windowEndIst;
  assessment.entryPrice = midPrice(windowBars[windowBars.length - 1]!);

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
    // A one-minute window has no later bar yet, so that candle is the suggestion.
    if (singleBar || next) {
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
  const windowLabel =
    assessment.windowStartIst && assessment.windowEndIst
      ? `${assessment.windowStartIst}–${assessment.windowEndIst}`
      : "last hour";
  return (
    `Deeppro3 ${side} ${windowLabel}: stock-vs-after BID ${assessment.stockAfter.bid} / OFFER ${assessment.stockAfter.offer}; ` +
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

interface OpenDeeppro3 {
  side: Deeppro3Side;
  entryIndex: number;
  entryPrice: number;
  bbMatchType: DeepakBbMatchType;
  assessment: Deeppro3WindowAssessment;
  lookbackMinutes: Deeppro3LookbackMinutes;
  armedForBreakeven: boolean;
}

function exitOnBar(
  open: OpenDeeppro3,
  snap: IndicatorSnapshot,
  squareOffPct: number,
): Deeppro3Exit | null {
  const { forceExitIst, breakevenArmPct } = config.deeppro3;
  const timeIst = formatIstTime(snap.timestamp);
  const exitMid = midPrice(snap);
  const movePct = favourableMovePct(open.side, open.entryPrice, exitMid);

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
  if (
    open.armedForBreakeven &&
    isBackToEntryPrice(open.side, open.entryPrice, exitMid)
  ) {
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
    open.armedForBreakeven = true;
  }
  return null;
}

function signalFromOpen(
  open: OpenDeeppro3,
  dateKey: string,
  squareOffPct: number,
  exit: Deeppro3Exit | null,
): Deeppro3Signal {
  const entryReason = reasonText(open.assessment);
  return {
    side: open.side,
    rule: "deeppro3",
    dateKey,
    timeIst: open.assessment.entryTimeIst ?? "",
    scenarioKey: deeppro3ScenarioKey(open.side, open.lookbackMinutes),
    lookbackMinutes: open.lookbackMinutes,
    price: open.entryPrice,
    squareOffPct,
    bbMatchType: open.bbMatchType,
    exit,
    reasons: exit
      ? [entryReason, exitReasonText(exit, config.deeppro3.breakevenArmPct)]
      : [entryReason],
  };
}

export function evaluateDeeppro3Day(
  snapshots: IndicatorSnapshot[],
  dateKey: string,
  options?: Deeppro3EvaluateOptions,
): Deeppro3ScanResult {
  const squareOffPct = resolveSquareOffPct(options);
  const lookbackMinutes = parseDeeppro3LookbackMinutes(options?.lookbackMinutes);
  const sessionBars = snapshots
    .filter(
      (snapshot) =>
        sameDay(snapshot, dateKey) &&
        isWithinIstSessionWindow(
          snapshot.timestamp,
          config.deeppro3.sessionStart,
          config.deeppro3.sessionEnd,
        ),
    )
    .sort((left, right) => left.timestamp.getTime() - right.timestamp.getTime());
  const signals: Deeppro3Signal[] = [];
  let open: OpenDeeppro3 | null = null;
  let lastWindowStart = "";
  let lastWindowEnd = "";

  for (const bar of sessionBars) {
    const entryIndex = snapshots.indexOf(bar);
    if (open) {
      const exit = exitOnBar(open, bar, squareOffPct);
      if (exit) {
        signals.push(signalFromOpen(open, dateKey, squareOffPct, exit));
        open = null;
      }
      continue;
    }

    const assessment = assessDeeppro3Window(snapshots, dateKey, bar, lookbackMinutes);
    if (assessment.windowStartIst && assessment.windowEndIst) {
      lastWindowStart = assessment.windowStartIst;
      lastWindowEnd = assessment.windowEndIst;
    }
    if (!assessment.side || assessment.entryPrice == null) {
      continue;
    }
    open = {
      side: assessment.side,
      entryIndex,
      entryPrice: assessment.entryPrice,
      bbMatchType: assessment.bbMatchType,
      assessment,
      lookbackMinutes,
      armedForBreakeven: false,
    };
  }

  if (open) {
    signals.push(signalFromOpen(open, dateKey, squareOffPct, null));
  }

  return {
    dateKey,
    rule: "deeppro3",
    windowStart: lastWindowStart,
    windowEnd: lastWindowEnd,
    signals,
  };
}

export function deeppro3SignalToTradeSignal(signal: Deeppro3Signal): DeepakTradeSignal {
  return {
    side: signal.side,
    scenarioKey: `deeppro3 ${signal.side === "BUY" ? "buy" : "sell"} ${signal.lookbackMinutes}m`,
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
