import { describe, expect, it } from "vitest";

import type { OrderBookRecordingSample, OrderBookSnapshot } from "../types/orderBook";
import {
  buildOrderBookRecordingFilename,
  buildOrderBookRecordingSample,
  buildOrderBookRecordingWorkbookXml,
  formatOrderBookRecordedAtIst,
  orderBookChangeFingerprint,
  trimOrderBookLiveTrail,
} from "./orderBookRecording";

const snapshot: OrderBookSnapshot = {
  symbol: "NSE:PNB",
  lastPrice: 150.43,
  buyQuantity: 1773231,
  sellQuantity: 2920024,
  bidOrders: 35,
  offerOrders: 9,
  bids: [
    { price: 150.43, orders: 7, quantity: 2057 },
    { price: 150.42, orders: 1, quantity: 195 },
    { price: 150.41, orders: 7, quantity: 3162 },
    { price: 150.40, orders: 11, quantity: 9805 },
    { price: 150.39, orders: 9, quantity: 12231 },
  ],
  offers: [
    { price: 150.45, orders: 1, quantity: 422 },
    { price: 150.46, orders: 1, quantity: 19 },
    { price: 150.47, orders: 2, quantity: 573 },
    { price: 150.48, orders: 1, quantity: 404 },
    { price: 150.49, orders: 4, quantity: 850 },
  ],
  rows: [],
};

describe("orderBookRecording", () => {
  it("formats recorded-at as IST YYYY-MM-DD HH:mm:ss", () => {
    expect(formatOrderBookRecordedAtIst(new Date("2026-11-23T07:46:00.000Z"))).toBe(
      "2026-11-23 13:16:00",
    );
  });

  it("fingerprints bid/offer/totals and stock price changes", () => {
    const same = orderBookChangeFingerprint(snapshot);
    expect(orderBookChangeFingerprint({ ...snapshot, rows: [] })).toBe(same);
    expect(
      orderBookChangeFingerprint({ ...snapshot, lastPrice: 150.44 }),
    ).not.toBe(same);
    expect(
      orderBookChangeFingerprint({
        ...snapshot,
        bids: snapshot.bids.map((row, index) =>
          index === 0 ? { ...row, quantity: 2100 } : row,
        ),
      }),
    ).not.toBe(same);
    expect(
      orderBookChangeFingerprint({ ...snapshot, buyQuantity: 1_800_000 }),
    ).not.toBe(same);
  });

  it("builds an Excel workbook with Kite bid/offer columns, totals, and stock price", () => {
    const first: OrderBookRecordingSample = buildOrderBookRecordingSample(
      snapshot,
      "5m",
      new Date("2026-11-23T07:46:00.000Z"),
    );
    const second: OrderBookRecordingSample = buildOrderBookRecordingSample(
      { ...snapshot, lastPrice: 150.44, buyQuantity: 1_773_500 },
      "5m",
      new Date("2026-11-23T07:46:01.000Z"),
    );
    const xml = buildOrderBookRecordingWorkbookXml([first, second]);

    expect(xml).toContain("Excel.Sheet");
    expect(xml).toContain("ss:Name=\"Changes\"");
    expect(xml).toContain("ss:Name=\"Kite view\"");
    expect(xml).toContain("ss:Name=\"Graph\"");
    expect(xml).toContain("Stock price");
    expect(xml).toContain("Highest BID qty price");
    expect(xml).toContain("Highest BID qty");
    expect(xml).toContain("Highest BID level");
    expect(xml).toContain("Highest OFFER qty price");
    expect(xml).toContain("Highest qty BID");
    expect(xml).toContain("BID 1");
    expect(xml).toContain("OFFER 5 Qty");
    expect(xml).toContain("Total Bid Qty");
    expect(xml).toContain("NSE:PNB");
    expect(xml).toContain("150.43");
    expect(xml).toContain("150.44");
    expect(xml).toContain("1773231");
    expect(xml).toContain("1773500");
    expect(xml).toContain("12231");
    expect(xml).toContain("850");
    expect(xml).toContain(">BID</Data>");
    expect(xml).toContain(">OFFER</Data>");
    expect(xml).toContain("5m");
    expect(buildOrderBookRecordingFilename([first], new Date("2026-11-23T07:46:00.000Z"))).toBe(
      "order-book_NSE-PNB_5m_2026-11-23.xls",
    );
  });

  it("writes the fattest of 5 bids, not the best-bid price or its qty", () => {
    const fatBook: OrderBookSnapshot = {
      ...snapshot,
      lastPrice: 150.8,
      bids: [
        { price: 150.8, orders: 2, quantity: 500 },
        { price: 150.75, orders: 4, quantity: 19032 },
        { price: 150.74, orders: 1, quantity: 2000 },
        { price: 150.73, orders: 1, quantity: 1000 },
        { price: 150.72, orders: 1, quantity: 800 },
      ],
      rows: [],
    };
    const xml = buildOrderBookRecordingWorkbookXml([
      buildOrderBookRecordingSample(fatBook, "1m", new Date("2026-11-23T08:56:17.000Z")),
    ]);
    expect(xml).toContain("150.75");
    expect(xml).toContain("19032");
    expect(xml).not.toContain("Max BID Qty");
  });

  it("trims a dense live trail to the selected window", () => {
    const samples = Array.from({ length: 70 }, (_, index) =>
      buildOrderBookRecordingSample(
        { ...snapshot, lastPrice: 150 + index },
        "1m",
        new Date(Date.parse("2026-11-25T06:00:00.000Z") + index * 1_000),
      ),
    );
    const trimmed = trimOrderBookLiveTrail(
      samples,
      60_000,
      Date.parse("2026-11-25T06:01:10.000Z"),
      100,
    );
    expect(trimmed).toHaveLength(60);
    expect(trimmed[0]?.snapshot.lastPrice).toBe(160);
    expect(trimmed[59]?.snapshot.lastPrice).toBe(219);
  });

  it("keeps ticks across a hidden-tab timer gap instead of collapsing the trail", () => {
    const beforeGap = Array.from({ length: 30 }, (_, index) =>
      buildOrderBookRecordingSample(
        { ...snapshot, lastPrice: 150 + index },
        "1m",
        new Date(Date.parse("2026-11-25T06:00:00.000Z") + index * 1_000),
      ),
    );
    const afterReturn = buildOrderBookRecordingSample(
      { ...snapshot, lastPrice: 180.5 },
      "1m",
      new Date("2026-11-25T06:06:00.000Z"),
    );
    const nextTick = buildOrderBookRecordingSample(
      { ...snapshot, lastPrice: 180.6 },
      "1m",
      new Date("2026-11-25T06:06:01.000Z"),
    );

    const trimmed = trimOrderBookLiveTrail(
      [...beforeGap, afterReturn, nextTick],
      60_000,
      Date.parse("2026-11-25T06:06:01.000Z"),
    );
    expect(trimmed).toHaveLength(30);
    expect(trimmed[0]?.snapshot.lastPrice).toBe(152);
    expect(trimmed[27]?.snapshot.lastPrice).toBe(179);
    expect(trimmed[28]?.snapshot.lastPrice).toBe(180.5);
    expect(trimmed[29]?.snapshot.lastPrice).toBe(180.6);
  });

  it("keeps only the last 30 live-graph instances", () => {
    const samples = Array.from({ length: 31 }, (_, index) =>
      buildOrderBookRecordingSample(
        { ...snapshot, lastPrice: 150 + index },
        "5m",
        new Date(Date.parse("2026-11-27T06:00:00.000Z") + index * 1_000),
      ),
    );
    const trimmed = trimOrderBookLiveTrail(
      samples,
      5 * 60_000,
      Date.parse("2026-11-27T06:00:31.000Z"),
    );
    expect(trimmed).toHaveLength(30);
    expect(trimmed[0]?.snapshot.lastPrice).toBe(151);
    expect(trimmed[29]?.snapshot.lastPrice).toBe(180);
  });
});
