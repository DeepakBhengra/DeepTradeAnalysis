import { describe, expect, it } from "vitest";

import type { FiveMinTouchMove } from "./orderBookFiveMinAnalysis";
import {
  buildStockAfterPoints,
  buildStockTimePoints,
  formatIstClock,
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

describe("buildStockTimePoints", () => {
  it("plots stock vs IST time for BID and OFFER, including waiting touches", () => {
    const points = buildStockTimePoints([
      touch({
        recordedAtIso: "2026-12-03T05:18:54.000Z",
        stockPrice: 146.24,
        afterPrice: 146.29,
        change: 0.05,
        direction: "up",
      }),
      touch({
        recordedAtIso: "2026-12-03T05:18:40.000Z",
        stockPrice: 146.3,
        touched: "highest_offer",
        highestOfferPrice: 146.3,
        afterPrice: null,
        change: null,
        direction: "waiting",
      }),
    ]);

    expect(points).toHaveLength(2);
    expect(points[0]?.marker).toBe("OFFER");
    expect(points[0]?.recordedAtMs).toBe(Date.parse("2026-12-03T05:18:40.000Z"));
    expect(points[1]?.marker).toBe("BID");
    expect(points[1]?.stock).toBe(146.24);
    expect(formatIstClock(points[1]!.recordedAtMs)).toBe("10:48:54");
  });

  it("drops an older session so the IST axis stays on the latest watch", () => {
    const points = buildStockTimePoints([
      touch({
        recordedAtIso: "2026-12-03T06:08:00.000Z",
        recordedAtIst: "2026-12-03 11:38:00",
        stockPrice: 148.0,
        afterPrice: 148.01,
        change: 0.01,
        direction: "up",
      }),
      touch({
        recordedAtIso: "2026-12-04T05:08:00.000Z",
        recordedAtIst: "2026-12-04 10:38:00",
        stockPrice: 148.5,
        afterPrice: 148.52,
        change: 0.02,
        direction: "up",
      }),
      touch({
        recordedAtIso: "2026-12-04T05:08:20.000Z",
        recordedAtIst: "2026-12-04 10:38:20",
        stockPrice: 148.6,
        touched: "highest_offer",
        highestOfferPrice: 148.6,
        afterPrice: 148.55,
        change: -0.05,
        direction: "down",
      }),
    ]);

    expect(points).toHaveLength(2);
    expect(points.map((point) => point.stock)).toEqual([148.5, 148.6]);
    expect(formatIstClock(points[0]!.recordedAtMs)).toBe("10:38:00");
    expect(formatIstClock(points[1]!.recordedAtMs)).toBe("10:38:20");
  });
});
