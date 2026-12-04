import type { DashboardSeriesPoint } from "../types/dashboard";
import type { OrderBookRecordingSample } from "../types/orderBook";
import {
  type Deeppro3LookbackMinutes,
} from "./deeppro3Lookback";
import {
  analyzeFiveMinuteOrderBook,
  trimFiveMinuteSamples,
} from "./orderBookFiveMinAnalysis";
import {
  buildStockAfterPoints,
  buildStockTimePoints,
} from "./orderBookStockAfterGraph";

/** Same 0.3% band as the dashboard BB close/crossed check. */
export const DEEPPRO3_BB_THRESHOLD_PCT = 0.3;
const BB_HOUR_SECONDS = 60 * 60;
const WATCH_SLACK_MS = 1_500;

export interface Deeppro3SideCounts {
  bid: number;
  offer: number;
}

export interface Deeppro3BbHour {
  ready: boolean;
  upper: number;
  lower: number;
  barCount: number;
}

export interface Deeppro3GraphSuggestion {
  watchMinutes: Deeppro3LookbackMinutes;
  watched: boolean;
  watchedMs: number;
  requiredMs: number;
  side: "BUY" | "SELL" | null;
  climbing: boolean;
  falling: boolean;
  startPrice: number | null;
  endPrice: number | null;
  stockAfter: Deeppro3SideCounts;
  stockTime: Deeppro3SideCounts;
  bb: Deeppro3BbHour;
  status: string;
}

function emptyCounts(): Deeppro3SideCounts {
  return { bid: 0, offer: 0 };
}

function countMarkers(
  markers: Array<"BID" | "OFFER" | "BOTH">,
): Deeppro3SideCounts {
  const counts = emptyCounts();
  for (const marker of markers) {
    if (marker === "BID" || marker === "BOTH") {
      counts.bid += 1;
    }
    if (marker === "OFFER" || marker === "BOTH") {
      counts.offer += 1;
    }
  }
  return counts;
}

function nearBand(
  level: number,
  price: number,
  close: number,
  thresholdPct: number,
): boolean {
  if (!(close > 0) || !Number.isFinite(level) || !Number.isFinite(price)) {
    return false;
  }
  return (Math.abs(level - price) / close) * 100 <= thresholdPct;
}

/** Last hour of 15-minute session candles. Five bars are required. */
export function countDeeppro3BbHour(
  series: DashboardSeriesPoint[],
  thresholdPct: number = DEEPPRO3_BB_THRESHOLD_PCT,
): Deeppro3BbHour {
  const bars = series
    .filter(
      (point) =>
        point.bbUpper != null &&
        point.bbLower != null &&
        Number.isFinite(point.close) &&
        point.close > 0,
    )
    .sort((left, right) => left.time - right.time);
  const end = bars[bars.length - 1];
  if (!end) {
    return { ready: false, upper: 0, lower: 0, barCount: 0 };
  }
  const start = end.time - BB_HOUR_SECONDS;
  const hour = bars.filter((point) => point.time >= start && point.time <= end.time);
  let upper = 0;
  let lower = 0;
  for (const point of hour) {
    const bbUpper = point.bbUpper;
    const bbLower = point.bbLower;
    if (bbUpper == null || bbLower == null) {
      continue;
    }
    if (point.high >= bbUpper || nearBand(bbUpper, point.high, point.close, thresholdPct)) {
      upper += 1;
    }
    if (point.low <= bbLower || nearBand(bbLower, point.low, point.close, thresholdPct)) {
      lower += 1;
    }
  }
  return {
    ready: hour.length >= 5,
    upper,
    lower,
    barCount: hour.length,
  };
}

function sampleTimeMs(iso: string): number {
  const time = Date.parse(iso);
  return Number.isFinite(time) ? time : Number.NaN;
}

export function suggestDeeppro3FromGraphs(input: {
  samples: OrderBookRecordingSample[];
  watchMinutes: Deeppro3LookbackMinutes;
  series?: DashboardSeriesPoint[];
  nowMs?: number;
  bbThresholdPct?: number;
}): Deeppro3GraphSuggestion {
  const nowMs = input.nowMs ?? Date.now();
  const requiredMs = input.watchMinutes * 60_000;
  const windowSamples = trimFiveMinuteSamples(input.samples, nowMs, requiredMs);
  const startMs = sampleTimeMs(windowSamples[0]?.recordedAtIso ?? "");
  const endMs = sampleTimeMs(windowSamples[windowSamples.length - 1]?.recordedAtIso ?? "");
  const watchedMs =
    Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : 0;
  const watched = windowSamples.length >= 2 && watchedMs + WATCH_SLACK_MS >= requiredMs;
  const analysis = analyzeFiveMinuteOrderBook(
    input.samples,
    nowMs,
    "5m",
    requiredMs,
  );
  const stockAfter = countMarkers(
    buildStockAfterPoints(analysis.touches).map((point) => point.marker),
  );
  const stockTime = countMarkers(
    buildStockTimePoints(analysis.touches).map((point) => point.marker),
  );
  const startPrice = analysis.startPrice;
  const endPrice = analysis.endPrice;
  const climbing =
    startPrice != null && endPrice != null && endPrice > startPrice;
  const falling =
    startPrice != null && endPrice != null && endPrice < startPrice;
  const bb = countDeeppro3BbHour(input.series ?? [], input.bbThresholdPct);
  const afterBidLeads = stockAfter.bid > stockAfter.offer;
  const afterOfferLeads = stockAfter.offer > stockAfter.bid;
  const timeBidLeads = stockTime.bid > stockTime.offer;
  const timeOfferLeads = stockTime.offer > stockTime.bid;
  const upperLeads = bb.upper > bb.lower;
  const lowerLeads = bb.lower > bb.upper;
  let side: "BUY" | "SELL" | null = null;
  if (watched && bb.ready) {
    if (afterBidLeads && upperLeads && climbing && timeBidLeads) {
      side = "BUY";
    } else if (afterOfferLeads && lowerLeads && falling && timeOfferLeads) {
      side = "SELL";
    }
  }

  return {
    watchMinutes: input.watchMinutes,
    watched,
    watchedMs,
    requiredMs,
    side,
    climbing,
    falling,
    startPrice,
    endPrice,
    stockAfter,
    stockTime,
    bb,
    status: statusText({
      watchMinutes: input.watchMinutes,
      watched,
      side,
      bbReady: bb.ready,
    }),
  };
}

function statusText(input: {
  watchMinutes: Deeppro3LookbackMinutes;
  watched: boolean;
  side: "BUY" | "SELL" | null;
  bbReady: boolean;
}): string {
  const label = input.watchMinutes === 1 ? "1 minute" : `${input.watchMinutes} minutes`;
  if (!input.watched) {
    return `Watching the highest BID and OFFER graphs for ${label}.`;
  }
  if (!input.bbReady) {
    return `Graphs watched for ${label}. BB proximity still needs the last hour of 15-minute candles.`;
  }
  if (input.side === "BUY") {
    return `BUY · both graphs favour highest BID and the last hour of 15-minute candles favours BB upper.`;
  }
  if (input.side === "SELL") {
    return `SELL · both graphs favour highest OFFER and the last hour of 15-minute candles favours BB lower.`;
  }
  return `No buy or sell. The two graphs and the last hour of BB proximity do not agree.`;
}
