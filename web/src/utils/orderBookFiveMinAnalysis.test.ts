import { describe, expect, it } from "vitest";

import type { OrderBookRecordingSample, OrderBookSnapshot } from "../types/orderBook";
import { buildOrderBookRecordingSample } from "./orderBookRecording";
import {
  analyzeFiveMinuteOrderBook,
  buildFiveMinAnalysisFilename,
  buildFiveMinAnalysisWorkbookXml,
} from "./orderBookFiveMinAnalysis";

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

function sample(
  snapshot: OrderBookSnapshot,
  iso: string,
): OrderBookRecordingSample {
  return buildOrderBookRecordingSample(snapshot, "5m", new Date(iso));
}

describe("analyzeFiveMinuteOrderBook", () => {
  it("tracks 5-min peak fat bid/offer qty, touches, and whether price went up or down", () => {
    const samples = [
      sample(book(), "2026-12-03T04:10:00.000Z"),
      sample(book({ lastPrice: 147.69 }), "2026-12-03T04:10:01.000Z"),
      sample(book({ lastPrice: 147.72 }), "2026-12-03T04:10:02.000Z"),
      sample(
        book({
          lastPrice: 147.75,
          offers: [
            { price: 147.74, orders: 3, quantity: 23 },
            { price: 147.75, orders: 12, quantity: 15_000 },
            { price: 147.76, orders: 1, quantity: 12 },
            { price: 147.77, orders: 3, quantity: 472 },
            { price: 147.78, orders: 3, quantity: 100 },
          ],
        }),
        "2026-12-03T04:10:03.000Z",
      ),
      sample(book({ lastPrice: 147.73 }), "2026-12-03T04:10:04.000Z"),
    ];

    const analysis = analyzeFiveMinuteOrderBook(
      samples,
      Date.parse("2026-12-03T04:10:04.000Z"),
    );

    expect(analysis.tickCount).toBe(5);
    expect(analysis.startPrice).toBe(147.74);
    expect(analysis.endPrice).toBe(147.73);
    expect(analysis.netChange).toBeCloseTo(-0.01);
    expect(analysis.peakBid).toMatchObject({
      quantity: 8336,
      price: 147.69,
    });
    expect(analysis.peakOffer).toMatchObject({
      quantity: 15_000,
      price: 147.75,
    });
    expect(analysis.touches).toHaveLength(2);
    expect(analysis.touches[0]).toMatchObject({
      direction: "up",
      afterPrice: 147.72,
      change: 0.03,
    });
    expect(analysis.touches[0]?.event.touched).toBe("highest_bid");
    expect(analysis.touches[1]).toMatchObject({
      direction: "down",
      afterPrice: 147.73,
      change: -0.02,
    });
    expect(analysis.touches[1]?.event.touched).toBe("highest_offer");
    expect(analysis.afterBid).toMatchObject({ up: 1, down: 0, flat: 0 });
    expect(analysis.afterOffer).toMatchObject({ up: 0, down: 1, flat: 0 });
  });

  it("marks the last touch as waiting until price leaves the level", () => {
    const samples = [
      sample(book({ lastPrice: 147.69 }), "2026-12-03T04:10:00.000Z"),
      sample(book({ lastPrice: 147.69 }), "2026-12-03T04:10:01.000Z"),
    ];
    const analysis = analyzeFiveMinuteOrderBook(
      samples,
      Date.parse("2026-12-03T04:10:01.000Z"),
    );
    expect(analysis.touches).toHaveLength(1);
    expect(analysis.touches[0]?.direction).toBe("waiting");
    expect(analysis.afterBid.waiting).toBe(1);
  });

  it("keeps the 5-min window after a hidden-tab clock jump", () => {
    const samples = [
      sample(book({ lastPrice: 147.69 }), "2026-12-03T04:10:00.000Z"),
      sample(book({ lastPrice: 147.7 }), "2026-12-03T04:10:01.000Z"),
      sample(book({ lastPrice: 147.71 }), "2026-12-03T04:16:00.000Z"),
    ];
    const analysis = analyzeFiveMinuteOrderBook(
      samples,
      Date.parse("2026-12-03T04:16:00.000Z"),
    );
    expect(analysis.tickCount).toBe(3);
    expect(analysis.startPrice).toBe(147.69);
    expect(analysis.endPrice).toBe(147.71);
  });

  it("builds a workbook with peaks, touches, and up/down", () => {
    const samples = [
      sample(book({ lastPrice: 147.69 }), "2026-12-03T04:10:00.000Z"),
      sample(book({ lastPrice: 147.7 }), "2026-12-03T04:10:01.000Z"),
    ];
    const analysis = analyzeFiveMinuteOrderBook(
      samples,
      Date.parse("2026-12-03T04:10:01.000Z"),
    );
    const xml = buildFiveMinAnalysisWorkbookXml(analysis);
    expect(xml).toContain("ss:Name=\"5min summary\"");
    expect(xml).toContain("ss:Name=\"Touches\"");
    expect(xml).toContain("Peak highest BID qty");
    expect(xml).toContain("Price after");
    expect(xml).toContain("Up");
    expect(xml).toContain(">8336<");
    expect(xml).toContain(">11210<");
    expect(buildFiveMinAnalysisFilename(analysis, new Date("2026-12-03T04:10:00.000Z"))).toBe(
      "order-book-5min-analysis_NSE-PNB_2026-12-03.xls",
    );
  });

  it("keeps more ticks for a 10-min window than a 5-min window", () => {
    const start = Date.parse("2026-12-03T04:10:00.000Z");
    const samples = Array.from({ length: 420 }, (_, index) =>
      sample(
        book({ lastPrice: Number((147.5 + index * 0.01).toFixed(2)) }),
        new Date(start + index * 1_000).toISOString(),
      ),
    );
    const now = start + 419 * 1_000;
    const five = analyzeFiveMinuteOrderBook(samples, now, "5m");
    const ten = analyzeFiveMinuteOrderBook(samples, now, "10m");
    expect(five.window).toBe("5m");
    expect(ten.window).toBe("10m");
    expect(five.tickCount).toBeLessThan(ten.tickCount);
    expect(ten.tickCount).toBe(420);
    expect(five.tickCount).toBeGreaterThan(250);
    expect(five.tickCount).toBeLessThanOrEqual(301);
  });
});
