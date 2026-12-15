import { describe, expect, it } from "vitest";
import {
  deeppro5DeadlineMs,
  deeppro5FirstCandleOpenMs,
  evaluateDeeppro5,
  type Deeppro5Candle,
  type Deeppro5LevelSample,
} from "../../src/rules/deeppro5Decision.js";

const FIVE = 5 * 60 * 1000;

function touch(
  partial: Partial<Deeppro5LevelSample> & Pick<Deeppro5LevelSample, "lastPrice" | "touched">,
): Deeppro5LevelSample {
  return {
    atMs: partial.atMs ?? 0,
    lastPrice: partial.lastPrice,
    highestBidPrice: partial.highestBidPrice ?? partial.lastPrice,
    highestOfferPrice: partial.highestOfferPrice ?? partial.lastPrice,
    touched: partial.touched,
  };
}

function upperCandle(openMs: number, crossed: boolean): Deeppro5Candle {
  return {
    openMs,
    open: 100,
    high: crossed ? 102 : 101.8,
    low: 99.5,
    close: 101,
    bbUpper: 101.9,
    bbLower: 98,
  };
}

function lowerCandle(openMs: number): Deeppro5Candle {
  return {
    openMs,
    open: 100,
    high: 100.2,
    low: 97.5,
    close: 98,
    bbUpper: 102,
    bbLower: 98.2,
  };
}

function run(openMs: number, build: (openMs: number) => Deeppro5Candle): Deeppro5Candle[] {
  return [0, 1, 2].map((step) => build(openMs + step * FIVE));
}

describe("evaluateDeeppro5", () => {
  it("buys when highest-bid touches step up and three green upper candles follow", () => {
    const decision = evaluateDeeppro5({
      minutes: 5,
      windowComplete: true,
      samples: [
        touch({ lastPrice: 100, touched: "highest_bid", highestBidPrice: 100 }),
        touch({ lastPrice: 100.4, touched: "highest_bid", highestBidPrice: 100.4 }),
        touch({ lastPrice: 100.8, touched: "highest_bid", highestBidPrice: 100.8 }),
      ],
      candles: run(0, (openMs) => upperCandle(openMs, true)),
    });
    expect(decision.side).toBe("BUY");
    expect(decision.bidTouches).toBe(3);
    expect(decision.bidSteppedUp).toBe(true);
    expect(decision.upperRun).toBe(true);
  });

  it("does not buy when one of the three upper candles is missing", () => {
    const candles = run(0, (openMs) => upperCandle(openMs, true));
    candles[1] = { ...candles[1]!, close: 99, open: 100 };
    const decision = evaluateDeeppro5({
      minutes: 5,
      windowComplete: true,
      samples: [
        touch({ lastPrice: 100, touched: "highest_bid", highestBidPrice: 100 }),
        touch({ lastPrice: 101, touched: "highest_bid", highestBidPrice: 101 }),
      ],
      candles,
    });
    expect(decision.upperRun).toBe(false);
    expect(decision.side).toBeNull();
  });

  it("counts a close within 0.30% and rejects a wider gap that did not cross", () => {
    const closeEnough = run(0, (openMs) => upperCandle(openMs, false));
    expect(
      evaluateDeeppro5({
        minutes: 5,
        windowComplete: true,
        samples: [
          touch({ lastPrice: 100, touched: "highest_bid", highestBidPrice: 100 }),
          touch({ lastPrice: 101, touched: "highest_bid", highestBidPrice: 101 }),
        ],
        candles: closeEnough,
      }).upperRun,
    ).toBe(true);

    const wide = run(0, (openMs) => ({
      ...upperCandle(openMs, false),
      high: 100.2,
      bbUpper: 101.5,
    }));
    expect(
      evaluateDeeppro5({
        minutes: 5,
        windowComplete: true,
        samples: [
          touch({ lastPrice: 100, touched: "highest_bid", highestBidPrice: 100 }),
          touch({ lastPrice: 101, touched: "highest_bid", highestBidPrice: 101 }),
        ],
        candles: wide,
      }).upperRun,
    ).toBe(false);
  });

  it("sells when highest-offer touches step down and three red lower candles follow", () => {
    const decision = evaluateDeeppro5({
      minutes: 5,
      windowComplete: true,
      samples: [
        touch({ lastPrice: 200, touched: "highest_offer", highestOfferPrice: 200 }),
        touch({ lastPrice: 199.4, touched: "highest_offer", highestOfferPrice: 199.4 }),
        touch({ lastPrice: 198.8, touched: "highest_offer", highestOfferPrice: 198.8 }),
      ],
      candles: run(0, lowerCandle),
    });
    expect(decision.side).toBe("SELL");
    expect(decision.offerSteppedDown).toBe(true);
    expect(decision.lowerRun).toBe(true);
  });

  it("stays flat when the bid steps and the offer steps both qualify", () => {
    const decision = evaluateDeeppro5({
      minutes: 5,
      windowComplete: true,
      samples: [
        touch({
          lastPrice: 100,
          touched: "both",
          highestBidPrice: 100,
          highestOfferPrice: 200,
        }),
        touch({
          lastPrice: 101,
          touched: "both",
          highestBidPrice: 101,
          highestOfferPrice: 199,
        }),
      ],
      candles: [
        ...run(0, (openMs) => upperCandle(openMs, true)),
        ...run(FIVE * 3, lowerCandle),
      ],
    });
    expect(decision.bidSteppedUp).toBe(true);
    expect(decision.offerSteppedDown).toBe(true);
    expect(decision.side).toBeNull();
  });

  it("breaks a run when a candle is missing between the events", () => {
    const candles = [
      upperCandle(0, true),
      upperCandle(FIVE * 2, true),
      upperCandle(FIVE * 3, true),
    ];
    const decision = evaluateDeeppro5({
      minutes: 5,
      windowComplete: true,
      samples: [
        touch({ lastPrice: 100, touched: "highest_bid", highestBidPrice: 100 }),
        touch({ lastPrice: 101, touched: "highest_bid", highestBidPrice: 101 }),
      ],
      candles,
    });
    expect(decision.upperRun).toBe(false);
  });

  it("does not signal before the three candles are complete", () => {
    const decision = evaluateDeeppro5({
      minutes: 5,
      windowComplete: false,
      samples: [
        touch({ lastPrice: 100, touched: "highest_bid", highestBidPrice: 100 }),
        touch({ lastPrice: 101, touched: "highest_bid", highestBidPrice: 101 }),
      ],
      candles: run(0, (openMs) => upperCandle(openMs, true)),
    });
    expect(decision.side).toBeNull();
    expect(decision.bidSteppedUp).toBe(true);
    expect(decision.reason).toMatch(/Still collecting/);
  });
});

describe("deeppro5 window", () => {
  it("starts the three 5-minute candles on the next open at or after the scan", () => {
    const started = Date.parse("2026-12-15T04:37:00.000Z");
    expect(new Date(deeppro5FirstCandleOpenMs(started, 5)).toISOString()).toBe(
      "2026-12-15T04:40:00.000Z",
    );
    expect(new Date(deeppro5DeadlineMs(started, 5)).toISOString()).toBe(
      "2026-12-15T04:55:00.000Z",
    );
  });
});
