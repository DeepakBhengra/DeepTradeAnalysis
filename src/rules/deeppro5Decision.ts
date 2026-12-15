/**
 * Deeppro5 watches from the moment Day Scan starts, for three candles of the
 * selected size (5, 10, or 15 minutes).
 *
 * BUY when both are true:
 *   most highest-bid touches stepped up
 *   three subsequent green candles each crossed the upper band or closed within 0.30%
 *
 * SELL when both are true:
 *   most highest-offer touches stepped down
 *   three subsequent red candles each crossed the lower band or closed within 0.30%
 *
 * If both sides qualify, there is no trade. Profit % and stop-loss % are the exits.
 */

import {
  classifyBbBottomMatch,
  classifyBbTopMatch,
} from "./bollingerUtils.js";
import {
  parseBbProximityMinutes,
  type BbProximityMinutes,
} from "./bbProximityInterval.js";

export const DEEPPRO5_RUN_LENGTH = 3;
export const DEEPPRO5_MINUTES = [5, 10, 15] as const;
export type Deeppro5Minutes = BbProximityMinutes;
export const DEEPPRO5_DEFAULT_MINUTES: Deeppro5Minutes = 5;

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const SESSION_OPEN_MINUTE = 9 * 60 + 15;

export type Deeppro5Touch = "highest_bid" | "highest_offer" | "both";
export type Deeppro5Side = "BUY" | "SELL";

export interface Deeppro5LevelSample {
  atMs: number;
  lastPrice: number;
  highestBidPrice: number | null;
  highestOfferPrice: number | null;
  touched: Deeppro5Touch | null;
}

export interface Deeppro5Candle {
  /** Candle open, epoch ms. */
  openMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  bbUpper: number;
  bbLower: number;
}

export interface Deeppro5Decision {
  side: Deeppro5Side | null;
  bidTouches: number;
  offerTouches: number;
  bidStepsUp: number;
  bidSteps: number;
  offerStepsDown: number;
  offerSteps: number;
  bidSteppedUp: boolean;
  offerSteppedDown: boolean;
  upperRun: boolean;
  lowerRun: boolean;
  reason: string;
}

export function parseDeeppro5Minutes(value: unknown): Deeppro5Minutes {
  return parseBbProximityMinutes(value) ?? DEEPPRO5_DEFAULT_MINUTES;
}

function pricePaise(value: number): number {
  return Math.round(value * 100);
}

/** First selected-size candle that opens at or after the scan start. */
export function deeppro5FirstCandleOpenMs(
  startedAtMs: number,
  minutes: Deeppro5Minutes,
): number {
  const intervalMs = minutes * 60 * 1000;
  const ist = new Date(startedAtMs + IST_OFFSET_MS);
  const minuteOfDay = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const intoMinuteMs = ist.getUTCSeconds() * 1000 + ist.getUTCMilliseconds();
  const midnightMs = startedAtMs - (minuteOfDay * 60 * 1000 + intoMinuteMs);
  const sessionOpenMs = midnightMs + SESSION_OPEN_MINUTE * 60 * 1000;
  if (startedAtMs <= sessionOpenMs) {
    return sessionOpenMs;
  }
  const sinceOpen = startedAtMs - sessionOpenMs;
  const into = sinceOpen % intervalMs;
  if (into === 0) {
    return startedAtMs;
  }
  return startedAtMs + (intervalMs - into);
}

/** When the third candle of the selected size has closed. */
export function deeppro5DeadlineMs(
  startedAtMs: number,
  minutes: Deeppro5Minutes,
): number {
  return (
    deeppro5FirstCandleOpenMs(startedAtMs, minutes) +
    DEEPPRO5_RUN_LENGTH * minutes * 60 * 1000
  );
}

function emptyDecision(reason: string): Deeppro5Decision {
  return {
    side: null,
    bidTouches: 0,
    offerTouches: 0,
    bidStepsUp: 0,
    bidSteps: 0,
    offerStepsDown: 0,
    offerSteps: 0,
    bidSteppedUp: false,
    offerSteppedDown: false,
    upperRun: false,
    lowerRun: false,
    reason,
  };
}

function touchPrices(
  samples: Deeppro5LevelSample[],
  side: "bid" | "offer",
): number[] {
  const prices: number[] = [];
  for (const sample of samples) {
    const hit =
      side === "bid"
        ? sample.touched === "highest_bid" || sample.touched === "both"
        : sample.touched === "highest_offer" || sample.touched === "both";
    if (!hit) {
      continue;
    }
    const price = side === "bid" ? sample.highestBidPrice : sample.highestOfferPrice;
    if (price == null || !Number.isFinite(price)) {
      continue;
    }
    prices.push(price);
  }
  return prices;
}

function countSteps(
  prices: number[],
  direction: "up" | "down",
): { toward: number; total: number } {
  let toward = 0;
  let total = 0;
  for (let index = 1; index < prices.length; index += 1) {
    const previous = pricePaise(prices[index - 1] ?? Number.NaN);
    const next = pricePaise(prices[index] ?? Number.NaN);
    if (!Number.isFinite(previous) || !Number.isFinite(next)) {
      continue;
    }
    total += 1;
    if (direction === "up" ? next > previous : next < previous) {
      toward += 1;
    }
  }
  return { toward, total };
}

function mostSteps(toward: number, total: number): boolean {
  return total > 0 && toward > total - toward;
}

function isGreen(candle: Deeppro5Candle): boolean {
  return candle.close > candle.open;
}

function isRed(candle: Deeppro5Candle): boolean {
  return candle.close < candle.open;
}

function upperEvent(candle: Deeppro5Candle): boolean {
  if (!isGreen(candle) || !Number.isFinite(candle.close) || candle.close <= 0) {
    return false;
  }
  return classifyBbTopMatch(candle.bbUpper, candle.high, candle.close) != null;
}

function lowerEvent(candle: Deeppro5Candle): boolean {
  if (!isRed(candle) || !Number.isFinite(candle.close) || candle.close <= 0) {
    return false;
  }
  return classifyBbBottomMatch(candle.bbLower, candle.low, candle.close) != null;
}

function hasSubsequentRun(
  candles: Deeppro5Candle[],
  minutes: Deeppro5Minutes,
  event: (candle: Deeppro5Candle) => boolean,
): boolean {
  const intervalMs = minutes * 60 * 1000;
  const ordered = [...candles].sort((left, right) => left.openMs - right.openMs);
  let run = 0;
  let previousOpen: number | null = null;
  for (const candle of ordered) {
    const adjacent =
      previousOpen != null && candle.openMs - previousOpen === intervalMs;
    if (!adjacent) {
      run = 0;
    }
    run = event(candle) ? run + 1 : 0;
    if (run >= DEEPPRO5_RUN_LENGTH) {
      return true;
    }
    previousOpen = candle.openMs;
  }
  return false;
}

export function evaluateDeeppro5(input: {
  samples: Deeppro5LevelSample[];
  candles: Deeppro5Candle[];
  minutes: Deeppro5Minutes;
  windowComplete: boolean;
}): Deeppro5Decision {
  const minutesLabel = `${input.minutes}m`;
  if (!input.windowComplete) {
    const partial = evaluateDeeppro5({
      ...input,
      windowComplete: true,
    });
    return {
      ...partial,
      side: null,
      reason: `Still collecting three ${minutesLabel} candles from the scan start.`,
    };
  }

  const bidPrices = touchPrices(input.samples, "bid");
  const offerPrices = touchPrices(input.samples, "offer");
  const bidSteps = countSteps(bidPrices, "up");
  const offerSteps = countSteps(offerPrices, "down");
  const bidSteppedUp = mostSteps(bidSteps.toward, bidSteps.total);
  const offerSteppedDown = mostSteps(offerSteps.toward, offerSteps.total);
  const upperRun = hasSubsequentRun(input.candles, input.minutes, upperEvent);
  const lowerRun = hasSubsequentRun(input.candles, input.minutes, lowerEvent);
  const buy = bidSteppedUp && upperRun;
  const sell = offerSteppedDown && lowerRun;

  const base: Deeppro5Decision = {
    side: null,
    bidTouches: bidPrices.length,
    offerTouches: offerPrices.length,
    bidStepsUp: bidSteps.toward,
    bidSteps: bidSteps.total,
    offerStepsDown: offerSteps.toward,
    offerSteps: offerSteps.total,
    bidSteppedUp,
    offerSteppedDown,
    upperRun,
    lowerRun,
    reason: "",
  };

  if (buy && sell) {
    return {
      ...base,
      reason:
        "Highest bids stepped up with three green upper-band candles, and offers stepped down with three red lower-band candles, so Deeppro5 stays flat.",
    };
  }
  if (buy) {
    return {
      ...base,
      side: "BUY",
      reason: `Most highest-bid touches stepped up (${bidSteps.toward} of ${bidSteps.total}), and three subsequent green ${minutesLabel} candles crossed or closed within 0.30% of the upper band.`,
    };
  }
  if (sell) {
    return {
      ...base,
      side: "SELL",
      reason: `Most highest-offer touches stepped down (${offerSteps.toward} of ${offerSteps.total}), and three subsequent red ${minutesLabel} candles crossed or closed within 0.30% of the lower band.`,
    };
  }
  if (input.samples.length === 0 && input.candles.length === 0) {
    return emptyDecision(`No order-book samples or ${minutesLabel} candles in the Deeppro5 window.`);
  }
  return {
    ...base,
    reason: buySellGap(base, minutesLabel),
  };
}

function buySellGap(decision: Deeppro5Decision, minutesLabel: string): string {
  const missing: string[] = [];
  if (!decision.bidSteppedUp) {
    missing.push("highest-bid touches did not mostly step up");
  }
  if (!decision.upperRun) {
    missing.push(`no three subsequent green ${minutesLabel} upper-band candles`);
  }
  if (!decision.offerSteppedDown) {
    missing.push("highest-offer touches did not mostly step down");
  }
  if (!decision.lowerRun) {
    missing.push(`no three subsequent red ${minutesLabel} lower-band candles`);
  }
  return `Deeppro5 stays flat: ${missing.join("; ")}.`;
}
