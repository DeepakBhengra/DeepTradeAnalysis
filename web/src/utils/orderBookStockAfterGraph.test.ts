import { describe, expect, it } from "vitest";

import type { FiveMinTouchMove } from "./orderBookFiveMinAnalysis";
import {
  buildStockAfterPoints,
  stockAfterPointLabel,
} from "./orderBookStockAfterGraph";

function touch(
  overrides: Partial<FiveMinTouchMove["event"]> &
    Pick<FiveMinTouchMove, "afterPrice" | "change" | "direction">,
): FiveMinTouchMove {
  const {
    afterPrice,
    change,
    direction,
    ...eventOverrides
  } = overrides;
  return {
    event: {
      recordedAtIso: "2026-12-03T05:18:54.000Z",
      recordedAtIst: "2026-12-03 10:48:54",
      symbol: "NSE:PNB",
      stockPrice: 146.24,
      touched: "highest_bid",
      highestBidPrice: 146.24,
      highestBidQty: 5122,
      highestBidLevel: 1,
      highestOfferPrice: 146.3,
      highestOfferQty: 1364,
      highestOfferLevel: 1,
      totalBidQty: 15_211_676,
      totalOfferQty: 22_542_222,
      totalBidOrders: 20,
      totalOfferOrders: 20,
      ...eventOverrides,
    },
    afterPrice,
    afterAtIst: "2026-12-03 10:48:55",
    change,
    direction,
  };
}

describe("buildStockAfterPoints", () => {
  it("plots stock vs after and labels the intersection as BID or OFFER", () => {
    const points = buildStockAfterPoints([
      touch({ afterPrice: 146.29, change: 0.05, direction: "up" }),
      touch({
        recordedAtIso: "2026-12-03T05:18:52.000Z",
        stockPrice: 146.3,
        touched: "highest_offer",
        highestOfferPrice: 146.3,
        afterPrice: 146.29,
        change: -0.01,
        direction: "down",
      }),
    ]);

    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({
      stock: 146.24,
      after: 146.29,
      marker: "BID",
      levelPrice: 146.24,
    });
    expect(stockAfterPointLabel(points[0]!)).toBe("BID 146.24");
    expect(points[1]).toMatchObject({
      stock: 146.3,
      after: 146.29,
      marker: "OFFER",
      levelPrice: 146.3,
    });
    expect(stockAfterPointLabel(points[1]!)).toBe("OFFER 146.30");
  });

  it("skips waiting touches that have no after price", () => {
    expect(
      buildStockAfterPoints([
        touch({ afterPrice: null, change: null, direction: "waiting" }),
      ]),
    ).toEqual([]);
  });
});
