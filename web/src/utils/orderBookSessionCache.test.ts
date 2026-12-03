import { afterEach, describe, expect, it } from "vitest";

import type { OrderBookSnapshot } from "../types/orderBook";
import { buildOrderBookRecordingSample } from "./orderBookRecording";
import {
  clearOrderBookSessionMemory,
  loadOrderBookSession,
  patchOrderBookSession,
  samplesBelongToSymbol,
} from "./orderBookSessionCache";
import { EMPTY_ORDER_BOOK_TOUCH_REPORT } from "./orderBookTouchReport";

const snapshot: OrderBookSnapshot = {
  symbol: "NSE:PNB",
  lastPrice: 147.25,
  buyQuantity: 100,
  sellQuantity: 200,
  bidOrders: 1,
  offerOrders: 1,
  bids: [{ price: 147.2, orders: 1, quantity: 16_773 }],
  offers: [{ price: 147.29, orders: 1, quantity: 3_313 }],
  rows: [],
};

describe("orderBookSessionCache", () => {
  afterEach(() => {
    clearOrderBookSessionMemory();
    sessionStorage.clear();
  });

  it("round-trips snapshot, trails, and touches through sessionStorage", () => {
    const sample = buildOrderBookRecordingSample(
      snapshot,
      "1m",
      new Date("2026-12-03T04:52:00.000Z"),
    );
    patchOrderBookSession("PNB", {
      snapshot,
      liveSamples: [sample],
      fiveMinSamples: [sample],
      touchState: {
        ...EMPTY_ORDER_BOOK_TOUCH_REPORT,
        lastTouchKey: "highest_offer|147.27|147.19|147.27",
      },
    });

    clearOrderBookSessionMemory();
    const restored = loadOrderBookSession("pnb");
    expect(restored.snapshot?.lastPrice).toBe(147.25);
    expect(restored.liveSamples).toHaveLength(1);
    expect(restored.fiveMinSamples[0]?.snapshot.symbol).toBe("NSE:PNB");
    expect(restored.touchState.lastTouchKey).toContain("highest_offer");
  });

  it("does not treat another symbol's samples as belonging to the current one", () => {
    const sample = buildOrderBookRecordingSample(
      snapshot,
      "1m",
      new Date("2026-12-03T04:52:00.000Z"),
    );
    expect(samplesBelongToSymbol([sample], "PNB")).toBe(true);
    expect(samplesBelongToSymbol([sample], "TCS")).toBe(false);
  });
});
