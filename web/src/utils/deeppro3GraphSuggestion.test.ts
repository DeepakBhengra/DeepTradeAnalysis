import { describe, expect, it } from "vitest";

import type { DashboardSeriesPoint } from "../types/dashboard";
import type { OrderBookRecordingSample, OrderBookSnapshot } from "../types/orderBook";
import { suggestDeeppro3FromGraphs, countDeeppro3BbHour } from "./deeppro3GraphSuggestion";
import { buildOrderBookRecordingSample } from "./orderBookRecording";

const NOW = Date.parse("2026-12-04T05:00:00.000Z");

function book(overrides: Partial<OrderBookSnapshot> = {}): OrderBookSnapshot {
  return {
    symbol: "NSE:PNB",
    lastPrice: 147.74,
    buyQuantity: 18_482,
    sellQuantity: 2_663_647,
    bidOrders: 23,
    offerOrders: 22,
    bids: [
      { price: 147.71, orders: 4, quantity: 1194 },
      { price: 147.7, orders: 7, quantity: 4563 },
      { price: 147.69, orders: 4, quantity: 8336 },
      { price: 147.68, orders: 4, quantity: 1462 },
      { price: 147.67, orders: 4, quantity: 900 },
    ],
    offers: [
      { price: 147.74, orders: 3, quantity: 23 },
      { price: 147.75, orders: 12, quantity: 11210 },
      { price: 147.76, orders: 1, quantity: 12 },
      { price: 147.77, orders: 3, quantity: 472 },
      { price: 147.78, orders: 3, quantity: 100 },
    ],
    rows: [],
    ...overrides,
  };
}

function sample(snapshot: OrderBookSnapshot, iso: string): OrderBookRecordingSample {
  return buildOrderBookRecordingSample(snapshot, "5m", new Date(iso));
}

function at(secondsFromStart: number): string {
  return new Date(NOW - 60_000 + secondsFromStart * 1000).toISOString();
}

function bidTouch(price: number): OrderBookSnapshot {
  return book({ lastPrice: 147.69, ...priceOverride(price) });
}

function offerTouch(): OrderBookSnapshot {
  return book({ lastPrice: 147.75 });
}

function priceOverride(lastPrice: number): Partial<OrderBookSnapshot> {
  return { lastPrice };
}

/** One minute of ticks: three BID touches that lift, one OFFER touch, price ends higher. */
function risingBidMinute(): OrderBookRecordingSample[] {
  return [
    sample(book({ lastPrice: 147.7 }), at(0)),
    sample(book({ lastPrice: 147.69 }), at(5)),
    sample(book({ lastPrice: 147.72 }), at(10)),
    sample(book({ lastPrice: 147.69 }), at(20)),
    sample(book({ lastPrice: 147.8 }), at(25)),
    sample(book({ lastPrice: 147.69 }), at(35)),
    sample(book({ lastPrice: 147.85 }), at(40)),
    sample(offerTouch(), at(50)),
    sample(book({ lastPrice: 147.9 }), at(60)),
  ];
}

function fallingOfferMinute(): OrderBookRecordingSample[] {
  return [
    sample(book({ lastPrice: 147.9 }), at(0)),
    sample(offerTouch(), at(5)),
    sample(book({ lastPrice: 147.7 }), at(10)),
    sample(offerTouch(), at(20)),
    sample(book({ lastPrice: 147.72 }), at(25)),
    sample(offerTouch(), at(35)),
    sample(book({ lastPrice: 147.71 }), at(40)),
    sample(bidTouch(147.69), at(50)),
    sample(book({ lastPrice: 147.68 }), at(60)),
  ];
}

function point(
  time: number,
  kind: "upper" | "lower" | "none",
): DashboardSeriesPoint {
  const close = 100;
  return {
    time,
    open: close,
    high: kind === "upper" ? 101.4 : 100.2,
    low: kind === "lower" ? 98.6 : 99.8,
    close,
    volume: 1,
    relVolume: null,
    bbUpper: 101,
    bbMiddle: 100,
    bbLower: 99,
    rsi: null,
    macd: null,
    signal: null,
    histogram: null,
  };
}

function hour(kind: "upper" | "lower"): DashboardSeriesPoint[] {
  const end = 1_700_000_000;
  return [0, 1, 2, 3, 4].map((step) => point(end - (4 - step) * 15 * 60, kind));
}

describe("countDeeppro3BbHour", () => {
  it("counts the last hour of 15-minute candles and waits until five bars exist", () => {
    const bars = hour("upper");
    expect(countDeeppro3BbHour(bars)).toEqual({
      ready: true,
      upper: 5,
      lower: 0,
      barCount: 5,
    });
    expect(countDeeppro3BbHour(bars.slice(1)).ready).toBe(false);
    const withOlder = [point(bars[0]!.time - 15 * 60, "lower"), ...bars];
    expect(countDeeppro3BbHour(withOlder).lower).toBe(0);
  });
});

describe("suggestDeeppro3FromGraphs", () => {
  it("suggests BUY from the live graphs once the watch and the BB hour agree", () => {
    const suggestion = suggestDeeppro3FromGraphs({
      samples: risingBidMinute(),
      watchMinutes: 1,
      series: hour("upper"),
      nowMs: NOW,
    });
    expect(suggestion.watched).toBe(true);
    expect(suggestion.climbing).toBe(true);
    expect(suggestion.stockAfter.bid).toBeGreaterThan(suggestion.stockAfter.offer);
    expect(suggestion.stockTime.bid).toBeGreaterThan(suggestion.stockTime.offer);
    expect(suggestion.side).toBe("BUY");
  });

  it("suggests SELL when the graphs and the BB hour are the opposite", () => {
    const suggestion = suggestDeeppro3FromGraphs({
      samples: fallingOfferMinute(),
      watchMinutes: 1,
      series: hour("lower"),
      nowMs: NOW,
    });
    expect(suggestion.falling).toBe(true);
    expect(suggestion.stockAfter.offer).toBeGreaterThan(suggestion.stockAfter.bid);
    expect(suggestion.stockTime.offer).toBeGreaterThan(suggestion.stockTime.bid);
    expect(suggestion.side).toBe("SELL");
  });

  it("does not suggest from a short slice of a longer watch", () => {
    const suggestion = suggestDeeppro3FromGraphs({
      samples: risingBidMinute(),
      watchMinutes: 5,
      series: hour("upper"),
      nowMs: NOW,
    });
    expect(suggestion.watched).toBe(false);
    expect(suggestion.side).toBeNull();
    expect(suggestion.status).toContain("5 minutes");
  });

  it("holds the suggestion when BB upper does not lead", () => {
    const suggestion = suggestDeeppro3FromGraphs({
      samples: risingBidMinute(),
      watchMinutes: 1,
      series: hour("lower"),
      nowMs: NOW,
    });
    expect(suggestion.watched).toBe(true);
    expect(suggestion.bb.ready).toBe(true);
    expect(suggestion.side).toBeNull();
  });

  it("holds the suggestion until the last hour of 15-minute candles is present", () => {
    const suggestion = suggestDeeppro3FromGraphs({
      samples: risingBidMinute(),
      watchMinutes: 1,
      series: hour("upper").slice(0, 3),
      nowMs: NOW,
    });
    expect(suggestion.bb.ready).toBe(false);
    expect(suggestion.side).toBeNull();
    expect(suggestion.status).toContain("15-minute");
  });

  it("does not let a BOTH touch decide the lead by itself", () => {
    const both = book({ lastPrice: 147.69 });
    both.offers = [
      { price: 147.69, orders: 3, quantity: 20_000 },
      { price: 147.75, orders: 12, quantity: 100 },
      { price: 147.76, orders: 1, quantity: 12 },
      { price: 147.77, orders: 3, quantity: 472 },
      { price: 147.78, orders: 3, quantity: 100 },
    ];
    const samples = [
      sample(book({ lastPrice: 147.7 }), at(0)),
      sample(both, at(20)),
      sample(book({ lastPrice: 147.8 }), at(40)),
      sample(book({ lastPrice: 147.85 }), at(60)),
    ];
    const suggestion = suggestDeeppro3FromGraphs({
      samples,
      watchMinutes: 1,
      series: hour("upper"),
      nowMs: NOW,
    });
    expect(suggestion.stockTime.bid).toBe(suggestion.stockTime.offer);
    expect(suggestion.side).toBeNull();
  });
});
