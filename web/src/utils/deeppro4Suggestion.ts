import type { OrderBookRecordingSample } from "../types/orderBook";
import { highestQuantityBid, highestQuantityOffer } from "./orderBookGraph";
import { pricesTouch } from "./orderBookTouchReport";

/** Keep these in step with src/rules/deeppro4Decision.ts. */
export const DEEPPRO4_WINDOW_MS = 5 * 60 * 1000;
export const DEEPPRO4_PRICE_CLOSE_PCT = 0.2;
export const DEEPPRO4_QTY_CLOSE_RATIO = 0.25;
const WINDOW_SLACK_MS = 2_000;

type Touch = "highest_bid" | "highest_offer" | "both";
type Side = "BUY" | "SELL";

interface LevelSample {
  atMs: number;
  lastPrice: number;
  highestBidPrice: number | null;
  highestBidQty: number | null;
  highestOfferPrice: number | null;
  highestOfferQty: number | null;
  touched: Touch | null;
}

export interface Deeppro4Suggestion {
  side: Side | null;
  offerTouches: number;
  bidTouches: number;
  climbing: boolean;
  falling: boolean;
  bookClose: boolean;
  windowComplete: boolean;
  status: string;
}

function pricesAreClose(left: number | null, right: number | null): boolean {
  if (left == null || right == null || left <= 0 || right <= 0) {
    return false;
  }
  return (Math.abs(left - right) / Math.max(left, right)) * 100 <= DEEPPRO4_PRICE_CLOSE_PCT;
}

function quantitiesAreClose(left: number | null, right: number | null): boolean {
  if (left == null || right == null || left <= 0 || right <= 0) {
    return false;
  }
  return Math.abs(left - right) / Math.max(left, right) <= DEEPPRO4_QTY_CLOSE_RATIO;
}

function recordedAtMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

function levelsFromSamples(samples: OrderBookRecordingSample[], nowMs: number): LevelSample[] {
  const windowStart = nowMs - DEEPPRO4_WINDOW_MS;
  const ordered = samples
    .map((sample) => ({ sample, atMs: recordedAtMs(sample.recordedAtIso) }))
    .filter((row) => row.atMs >= windowStart && row.atMs <= nowMs + WINDOW_SLACK_MS)
    .sort((left, right) => left.atMs - right.atMs);

  let lastTouchKey: string | null = null;
  const levels: LevelSample[] = [];
  for (const row of ordered) {
    const snapshot = row.sample.snapshot;
    const bid = highestQuantityBid(snapshot);
    const offer = highestQuantityOffer(snapshot);
    const bidTouch = bid != null && pricesTouch(snapshot.lastPrice, bid.price);
    const offerTouch = offer != null && pricesTouch(snapshot.lastPrice, offer.price);
    const touched: Touch | null =
      bidTouch && offerTouch ? "both" : bidTouch ? "highest_bid" : offerTouch ? "highest_offer" : null;
    let edge: Touch | null = null;
    if (!touched) {
      lastTouchKey = null;
    } else {
      const key = [touched, snapshot.lastPrice, bid?.price ?? "", offer?.price ?? ""].join("|");
      if (key !== lastTouchKey) {
        edge = touched;
      }
      lastTouchKey = key;
    }
    levels.push({
      atMs: row.atMs,
      lastPrice: snapshot.lastPrice,
      highestBidPrice: bid?.price ?? null,
      highestBidQty: bid?.quantity ?? null,
      highestOfferPrice: offer?.price ?? null,
      highestOfferQty: offer?.quantity ?? null,
      touched: edge,
    });
  }
  return levels;
}

export function suggestDeeppro4FromSamples(
  samples: OrderBookRecordingSample[],
  nowMs: number = Date.now(),
): Deeppro4Suggestion {
  const levels = levelsFromSamples(samples, nowMs);
  if (levels.length === 0) {
    return {
      side: null,
      offerTouches: 0,
      bidTouches: 0,
      climbing: false,
      falling: false,
      bookClose: false,
      windowComplete: false,
      status: "Deeppro4 is waiting for 5 minutes of live bid and offer.",
    };
  }

  let bidTouches = 0;
  let offerTouches = 0;
  for (const sample of levels) {
    if (sample.touched === "highest_bid" || sample.touched === "both") {
      bidTouches += 1;
    }
    if (sample.touched === "highest_offer" || sample.touched === "both") {
      offerTouches += 1;
    }
  }
  const first = levels[0]?.lastPrice ?? Number.NaN;
  const last = levels[levels.length - 1];
  const climbing = levels.length >= 2 && (last?.lastPrice ?? 0) > first;
  const falling = levels.length >= 2 && (last?.lastPrice ?? 0) < first;
  const bookClose =
    last != null &&
    pricesAreClose(last.highestBidPrice, last.highestOfferPrice) &&
    quantitiesAreClose(last.highestBidQty, last.highestOfferQty);
  const span = (last?.atMs ?? 0) - (levels[0]?.atMs ?? 0);
  const windowComplete = span >= DEEPPRO4_WINDOW_MS - WINDOW_SLACK_MS;
  const pathTouch: Side | null =
    offerTouches > bidTouches ? "BUY" : bidTouches > offerTouches ? "SELL" : null;
  const pathClimb: Side | null =
    climbing && offerTouches > 0 && bookClose
      ? "BUY"
      : falling && bidTouches > 0 && bookClose
        ? "SELL"
        : null;
  const resolved: Side | null =
    !windowComplete || (pathTouch && pathClimb && pathTouch !== pathClimb)
      ? null
      : (pathTouch ?? pathClimb);

  const elapsedSec = Math.max(0, Math.round(span / 1000));
  const clock = `${Math.floor(elapsedSec / 60)}:${String(elapsedSec % 60).padStart(2, "0")}`;
  let status = `Collecting ${clock} of 5:00 · offer touches ${offerTouches} · bid touches ${bidTouches}.`;
  if (windowComplete && pathTouch && pathClimb && pathTouch !== pathClimb) {
    status = "Touch count and the climb/fall book disagree, so Deeppro4 stays flat.";
  } else if (resolved === "BUY") {
    status =
      pathTouch === "BUY"
        ? "BUY · more highest-offer touches than highest-bid touches over 5 minutes."
        : "BUY · price is climbing into a highest offer with the highest bid price and quantity close to it.";
  } else if (resolved === "SELL") {
    status =
      pathTouch === "SELL"
        ? "SELL · more highest-bid touches than highest-offer touches over 5 minutes."
        : "SELL · price is falling into a highest bid with the highest offer price and quantity close to it.";
  } else if (windowComplete) {
    status = "5 minutes complete · no Deeppro4 buy or sell on this stock.";
  }

  return {
    side: resolved,
    offerTouches,
    bidTouches,
    climbing,
    falling,
    bookClose,
    windowComplete,
    status,
  };
}
