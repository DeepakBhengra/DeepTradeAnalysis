import { describe, expect, it } from "vitest";
import type { OrderBookRecordingSample, OrderBookSnapshot } from "../types/orderBook";
import { suggestDeeppro4FromSamples } from "./deeppro4Suggestion";

function sample(
  atMs: number,
  lastPrice: number,
  bidPrice: number,
  bidQty: number,
  offerPrice: number,
  offerQty: number,
): OrderBookRecordingSample {
  const snapshot: OrderBookSnapshot = {
    symbol: "INFY",
    lastPrice,
    buyQuantity: bidQty,
    sellQuantity: offerQty,
    bidOrders: 1,
    offerOrders: 1,
    bids: [{ price: bidPrice, orders: 1, quantity: bidQty }],
    offers: [{ price: offerPrice, orders: 1, quantity: offerQty }],
    rows: [],
  };
  return {
    recordedAtIso: new Date(atMs).toISOString(),
    recordedAtIst: "10:00:00",
    interval: "1m",
    snapshot,
  };
}

describe("suggestDeeppro4FromSamples", () => {
  it("buys after 5 minutes when offer touches lead", () => {
    const start = Date.parse("2026-12-08T04:30:00.000Z");
    const suggestion = suggestDeeppro4FromSamples(
      [
        sample(start, 100, 99, 400, 100, 20),
        sample(start + 60_000, 100.4, 100.4, 400, 101, 20),
        sample(start + 299_000, 101, 100.2, 400, 101, 20),
      ],
      start + 299_000,
    );
    expect(suggestion.windowComplete).toBe(true);
    expect(suggestion.side).toBe("BUY");
    expect(suggestion.offerTouches).toBe(2);
    expect(suggestion.bidTouches).toBe(1);
  });

  it("waits until the trail covers 5 minutes", () => {
    const start = Date.parse("2026-12-08T04:30:00.000Z");
    const suggestion = suggestDeeppro4FromSamples(
      [
        sample(start, 100, 99, 400, 100, 20),
        sample(start + 30_000, 101, 100, 400, 101, 20),
      ],
      start + 30_000,
    );
    expect(suggestion.windowComplete).toBe(false);
    expect(suggestion.side).toBeNull();
  });
});
