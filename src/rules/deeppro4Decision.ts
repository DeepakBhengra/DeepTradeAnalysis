/**
 * Deeppro4 reads five minutes of live highest-bid / highest-offer touches.
 *
 * Path A — touch count on the two graphs:
 *   more highest-offer touches than highest-bid touches → BUY
 *   more highest-bid touches than highest-offer touches → SELL
 *
 * Path B — climb / fall with the book tight:
 *   price climbing, at least one highest-offer touch, and the highest bid
 *   price and quantity close to the highest offer → BUY
 *   the opposite (falling, highest-bid touch, offer close to that bid) → SELL
 *
 * A side is a signal when one path says it and the other does not contradict.
 * BOTH counts toward both touch totals and cannot create a lead by itself.
 */

export const DEEPPRO4_WINDOW_MS = 5 * 60 * 1000;
/** Highest bid and offer prices within this percent of each other. */
export const DEEPPRO4_PRICE_CLOSE_PCT = 0.2;
/** |qty difference| / larger qty at or under this fraction. */
export const DEEPPRO4_QTY_CLOSE_RATIO = 0.25;

export type Deeppro4Touch = "highest_bid" | "highest_offer" | "both";
export type Deeppro4Side = "BUY" | "SELL";

export interface Deeppro4LevelSample {
  atMs: number;
  lastPrice: number;
  highestBidPrice: number | null;
  highestBidQty: number | null;
  highestOfferPrice: number | null;
  highestOfferQty: number | null;
  /** Set only when last price newly meets the fattest bid or offer. */
  touched: Deeppro4Touch | null;
}

export interface Deeppro4Decision {
  side: Deeppro4Side | null;
  offerTouches: number;
  bidTouches: number;
  climbing: boolean;
  falling: boolean;
  bookClose: boolean;
  touchedOffer: boolean;
  touchedBid: boolean;
  pathTouch: Deeppro4Side | null;
  pathClimb: Deeppro4Side | null;
  reason: string;
}

export function pricesAreClose(
  left: number | null,
  right: number | null,
  pct: number = DEEPPRO4_PRICE_CLOSE_PCT,
): boolean {
  if (left == null || right == null || left <= 0 || right <= 0) {
    return false;
  }
  if (!Number.isFinite(left) || !Number.isFinite(right)) {
    return false;
  }
  const span = Math.max(left, right);
  return (Math.abs(left - right) / span) * 100 <= pct;
}

export function quantitiesAreClose(
  left: number | null,
  right: number | null,
  ratio: number = DEEPPRO4_QTY_CLOSE_RATIO,
): boolean {
  if (left == null || right == null || left <= 0 || right <= 0) {
    return false;
  }
  if (!Number.isFinite(left) || !Number.isFinite(right)) {
    return false;
  }
  const span = Math.max(left, right);
  return Math.abs(left - right) / span <= ratio;
}

function emptyDecision(reason: string): Deeppro4Decision {
  return {
    side: null,
    offerTouches: 0,
    bidTouches: 0,
    climbing: false,
    falling: false,
    bookClose: false,
    touchedOffer: false,
    touchedBid: false,
    pathTouch: null,
    pathClimb: null,
    reason,
  };
}

export function evaluateDeeppro4Samples(
  samples: Deeppro4LevelSample[],
  windowComplete: boolean,
): Deeppro4Decision {
  if (samples.length === 0) {
    return emptyDecision(
      windowComplete
        ? "No order-book samples in the 5-minute window."
        : "Collecting the 5-minute order book.",
    );
  }

  let bidTouches = 0;
  let offerTouches = 0;
  for (const sample of samples) {
    if (sample.touched === "highest_bid" || sample.touched === "both") {
      bidTouches += 1;
    }
    if (sample.touched === "highest_offer" || sample.touched === "both") {
      offerTouches += 1;
    }
  }

  const first = samples[0]?.lastPrice ?? Number.NaN;
  const lastSample = samples[samples.length - 1];
  const last = lastSample?.lastPrice ?? Number.NaN;
  const climbing = samples.length >= 2 && last > first;
  const falling = samples.length >= 2 && last < first;
  const bookClose =
    lastSample != null &&
    pricesAreClose(lastSample.highestBidPrice, lastSample.highestOfferPrice) &&
    quantitiesAreClose(lastSample.highestBidQty, lastSample.highestOfferQty);
  const touchedOffer = offerTouches > 0;
  const touchedBid = bidTouches > 0;
  const pathTouch: Deeppro4Side | null =
    offerTouches > bidTouches ? "BUY" : bidTouches > offerTouches ? "SELL" : null;
  const pathClimb: Deeppro4Side | null =
    climbing && touchedOffer && bookClose
      ? "BUY"
      : falling && touchedBid && bookClose
        ? "SELL"
        : null;

  const base: Deeppro4Decision = {
    side: null,
    offerTouches,
    bidTouches,
    climbing,
    falling,
    bookClose,
    touchedOffer,
    touchedBid,
    pathTouch,
    pathClimb,
    reason: "",
  };

  if (!windowComplete) {
    return {
      ...base,
      reason: "Still collecting 5 minutes of highest bid and offer touches.",
    };
  }

  if (pathTouch && pathClimb && pathTouch !== pathClimb) {
    return {
      ...base,
      reason:
        "Touch count and the climb/fall book disagree, so Deeppro4 stays flat.",
    };
  }

  const side = pathTouch ?? pathClimb;
  if (!side) {
    return {
      ...base,
      reason:
        "Neither more offer touches, nor a climb into a tight offer, nor the sell opposite.",
    };
  }

  if (side === "BUY" && pathTouch === "BUY" && pathClimb === "BUY") {
    return {
      ...base,
      side,
      reason:
        "More highest-offer touches than highest-bid touches, and price is climbing into a bid that is close to that offer.",
    };
  }
  if (side === "SELL" && pathTouch === "SELL" && pathClimb === "SELL") {
    return {
      ...base,
      side,
      reason:
        "More highest-bid touches than highest-offer touches, and price is falling into an offer that is close to that bid.",
    };
  }
  if (side === "BUY" && pathTouch === "BUY") {
    return {
      ...base,
      side,
      reason: "Stock price touched more highest-offer points than highest-bid points.",
    };
  }
  if (side === "SELL" && pathTouch === "SELL") {
    return {
      ...base,
      side,
      reason: "Stock price touched more highest-bid points than highest-offer points.",
    };
  }
  if (side === "BUY") {
    return {
      ...base,
      side,
      reason:
        "Price is climbing, touched the highest offer, and the highest bid price and quantity are close to that offer.",
    };
  }
  return {
    ...base,
    side,
    reason:
      "Price is falling, touched the highest bid, and the highest offer price and quantity are close to that bid.",
  };
}
