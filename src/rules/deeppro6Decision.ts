/**
 * Deeppro6 watches from the moment Day Scan starts, for three candles of the
 * selected size (5, 10, or 15 minutes).
 *
 * BUY when three subsequent candles are green or red and each crossed the upper
 * band by any amount (a larger cross is the stronger read) or its high closed
 * within 0.30% of the upper band.
 *
 * SELL when three subsequent candles are red or green and each crossed the lower
 * band by any amount (a deeper cross is the stronger read) or its low closed
 * within 0.30% of the lower band.
 *
 * If both sides qualify, there is no trade. Profit % and stop-loss % are the exits.
 */

import { bbMatchGapPct, classifyBbBottomMatch, classifyBbTopMatch } from "./bollingerUtils.js";
import {
  DEEPPRO5_RUN_LENGTH,
  type Deeppro5Candle,
  type Deeppro5Minutes,
} from "./deeppro5Decision.js";

export const DEEPPRO6_RUN_LENGTH = DEEPPRO5_RUN_LENGTH;

/**
 * Same stock, either side, stays out through this long after its entry time.
 * An entry at 09:40 does not fire again at 09:55.
 */
export const DEEPPRO6_REPEAT_COOLDOWN_MS = 15 * 60 * 1000;

export interface Deeppro6Decision {
  side: "BUY" | "SELL" | null;
  upperRun: boolean;
  lowerRun: boolean;
  matchType: "crossed" | "close" | null;
  /** Largest cross beyond the band, as a percent of that candle's close. */
  bestCrossPct: number | null;
  reason: string;
}

interface BandHit {
  match: "crossed" | "close";
  gapPct: number;
}

interface RunRead {
  matched: boolean;
  matchType: "crossed" | "close" | null;
  bestCrossPct: number | null;
}

function isGreen(candle: Deeppro5Candle): boolean {
  return candle.close > candle.open;
}

function isRed(candle: Deeppro5Candle): boolean {
  return candle.close < candle.open;
}

function hasColor(candle: Deeppro5Candle): boolean {
  return isGreen(candle) || isRed(candle);
}

function upperHit(candle: Deeppro5Candle): BandHit | null {
  if (!hasColor(candle) || !Number.isFinite(candle.close) || candle.close <= 0) {
    return null;
  }
  const match = classifyBbTopMatch(candle.bbUpper, candle.high, candle.close);
  if (!match) {
    return null;
  }
  return {
    match,
    gapPct: bbMatchGapPct(match, "top", candle.bbUpper, candle.high, candle.close),
  };
}

function lowerHit(candle: Deeppro5Candle): BandHit | null {
  if (!hasColor(candle) || !Number.isFinite(candle.close) || candle.close <= 0) {
    return null;
  }
  const match = classifyBbBottomMatch(candle.bbLower, candle.low, candle.close);
  if (!match) {
    return null;
  }
  return {
    match,
    gapPct: bbMatchGapPct(match, "bottom", candle.bbLower, candle.low, candle.close),
  };
}

function findRun(
  candles: Deeppro5Candle[],
  minutes: Deeppro5Minutes,
  hit: (candle: Deeppro5Candle) => BandHit | null,
): RunRead {
  const intervalMs = minutes * 60 * 1000;
  const ordered = [...candles].sort((left, right) => left.openMs - right.openMs);
  const streak: BandHit[] = [];
  let previousOpen: number | null = null;
  for (const candle of ordered) {
    const adjacent =
      previousOpen != null && candle.openMs - previousOpen === intervalMs;
    if (!adjacent) {
      streak.length = 0;
    }
    const event = hit(candle);
    if (!event) {
      streak.length = 0;
    } else {
      streak.push(event);
    }
    if (streak.length >= DEEPPRO6_RUN_LENGTH) {
      const window = streak.slice(-DEEPPRO6_RUN_LENGTH);
      const crosses = window.filter((item) => item.match === "crossed");
      return {
        matched: true,
        matchType: crosses.length > 0 ? "crossed" : "close",
        bestCrossPct:
          crosses.length > 0
            ? Math.max(...crosses.map((item) => item.gapPct))
            : null,
      };
    }
    previousOpen = candle.openMs;
  }
  return { matched: false, matchType: null, bestCrossPct: null };
}

function formatPct(value: number): string {
  return `${value.toFixed(2)}%`;
}

function buyReason(minutesLabel: string, run: RunRead): string {
  if (run.matchType === "crossed" && run.bestCrossPct != null) {
    return `Three subsequent green or red ${minutesLabel} candles each crossed the upper band or closed within 0.30% of it. The strongest upper cross is ${formatPct(run.bestCrossPct)} beyond the band.`;
  }
  return `Three subsequent green or red ${minutesLabel} candles each closed within 0.30% of the upper band.`;
}

function sellReason(minutesLabel: string, run: RunRead): string {
  if (run.matchType === "crossed" && run.bestCrossPct != null) {
    return `Three subsequent red or green ${minutesLabel} candles each crossed the lower band or closed within 0.30% of it. The strongest lower cross is ${formatPct(run.bestCrossPct)} beyond the band.`;
  }
  return `Three subsequent red or green ${minutesLabel} candles each closed within 0.30% of the lower band.`;
}

export function evaluateDeeppro6(input: {
  candles: Deeppro5Candle[];
  minutes: Deeppro5Minutes;
  windowComplete: boolean;
}): Deeppro6Decision {
  const minutesLabel = `${input.minutes}m`;
  if (!input.windowComplete) {
    const partial = evaluateDeeppro6({ ...input, windowComplete: true });
    return {
      ...partial,
      side: null,
      reason: `Still collecting three ${minutesLabel} candles from the scan start.`,
    };
  }

  const upper = findRun(input.candles, input.minutes, upperHit);
  const lower = findRun(input.candles, input.minutes, lowerHit);
  const base: Deeppro6Decision = {
    side: null,
    upperRun: upper.matched,
    lowerRun: lower.matched,
    matchType: null,
    bestCrossPct: null,
    reason: "",
  };

  if (upper.matched && lower.matched) {
    return {
      ...base,
      reason:
        "Three upper-band candles and three lower-band candles both qualify, so Deeppro6 stays flat.",
    };
  }
  if (upper.matched) {
    return {
      ...base,
      side: "BUY",
      matchType: upper.matchType,
      bestCrossPct: upper.bestCrossPct,
      reason: buyReason(minutesLabel, upper),
    };
  }
  if (lower.matched) {
    return {
      ...base,
      side: "SELL",
      matchType: lower.matchType,
      bestCrossPct: lower.bestCrossPct,
      reason: sellReason(minutesLabel, lower),
    };
  }
  if (input.candles.length === 0) {
    return {
      ...base,
      reason: `No ${minutesLabel} candles in the Deeppro6 window.`,
    };
  }
  return {
    ...base,
    reason: `Deeppro6 stays flat: no three subsequent green or red ${minutesLabel} upper-band candles; no three subsequent red or green ${minutesLabel} lower-band candles.`,
  };
}
