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

export const DEEPPRO3_LOOKBACK_OPTIONS = [1, 5, 15] as const;
export type Deeppro3LookbackMinutes = (typeof DEEPPRO3_LOOKBACK_OPTIONS)[number];
export const DEEPPRO3_DEFAULT_LOOKBACK: Deeppro3LookbackMinutes = 5;

export type Deeppro3ScenarioKey =
  | "buy_1m"
  | "sell_1m"
  | "buy_5m"
  | "sell_5m"
  | "buy_15m"
  | "sell_15m";

export function parseDeeppro3LookbackMinutes(
  value: unknown,
): Deeppro3LookbackMinutes {
  const parsed = typeof value === "number" ? value : Number(value);
  if (parsed === 1 || parsed === 5 || parsed === 15) {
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
  /** How long to watch the live highest-bid and highest-offer graphs. */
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
 * Wick shape of one candle. The live Deeppro3 suggestion does not use this.
 * Buy and sell are counted from the order-book graphs.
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
  const barMinutes = 1;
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

export function evaluateDeeppro3Day(
  snapshots: IndicatorSnapshot[],
  dateKey: string,
  _options?: Deeppro3EvaluateOptions,
): Deeppro3ScanResult {
  // Buy and sell come from the live highest-bid / highest-offer graphs.
  // Candle wicks are not a stand-in for those graphs, so a historical day
  // scan does not open a Deeppro3 trade.
  void snapshots;
  return {
    dateKey,
    rule: "deeppro3",
    windowStart: "",
    windowEnd: "",
    signals: [],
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
