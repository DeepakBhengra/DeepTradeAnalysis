import { describe, expect, it } from "vitest";
import {
  evaluateDeeppro4Samples,
  type Deeppro4LevelSample,
} from "../../src/rules/deeppro4Decision.js";

function sample(
  partial: Partial<Deeppro4LevelSample> & Pick<Deeppro4LevelSample, "lastPrice">,
): Deeppro4LevelSample {
  return {
    atMs: partial.atMs ?? 0,
    lastPrice: partial.lastPrice,
    highestBidPrice: partial.highestBidPrice ?? null,
    highestBidQty: partial.highestBidQty ?? null,
    highestOfferPrice: partial.highestOfferPrice ?? null,
    highestOfferQty: partial.highestOfferQty ?? null,
    touched: partial.touched ?? null,
  };
}

describe("evaluateDeeppro4Samples", () => {
  it("buys when offer touches lead, even if the book is not tight", () => {
    const decision = evaluateDeeppro4Samples(
      [
        sample({ lastPrice: 100, touched: "highest_offer" }),
        sample({ lastPrice: 100.4, touched: "highest_bid" }),
        sample({ lastPrice: 101, touched: "highest_offer" }),
      ],
      true,
    );
    expect(decision.side).toBe("BUY");
    expect(decision.pathTouch).toBe("BUY");
    expect(decision.offerTouches).toBe(2);
    expect(decision.bidTouches).toBe(1);
  });

  it("sells when bid touches lead", () => {
    const decision = evaluateDeeppro4Samples(
      [
        sample({ lastPrice: 200, touched: "highest_bid" }),
        sample({ lastPrice: 199.5, touched: "highest_offer" }),
        sample({ lastPrice: 199, touched: "highest_bid" }),
      ],
      true,
    );
    expect(decision.side).toBe("SELL");
    expect(decision.pathTouch).toBe("SELL");
  });

  it("buys on a climb into a tight offer when touch counts are tied", () => {
    const decision = evaluateDeeppro4Samples(
      [
        sample({
          lastPrice: 100,
          highestBidPrice: 99.9,
          highestBidQty: 100,
          highestOfferPrice: 100.05,
          highestOfferQty: 100,
        }),
        sample({
          lastPrice: 100.2,
          touched: "highest_offer",
          highestBidPrice: 100.1,
          highestBidQty: 100,
          highestOfferPrice: 100.2,
          highestOfferQty: 110,
        }),
        sample({
          lastPrice: 100.4,
          touched: "highest_bid",
          highestBidPrice: 100.4,
          highestBidQty: 100,
          highestOfferPrice: 100.5,
          highestOfferQty: 100,
        }),
        sample({
          lastPrice: 100.6,
          highestBidPrice: 100.5,
          highestBidQty: 100,
          highestOfferPrice: 100.6,
          highestOfferQty: 105,
        }),
      ],
      true,
    );
    expect(decision.pathTouch).toBeNull();
    expect(decision.pathClimb).toBe("BUY");
    expect(decision.side).toBe("BUY");
    expect(decision.bookClose).toBe(true);
  });

  it("sells when price falls into a tight bid", () => {
    const decision = evaluateDeeppro4Samples(
      [
        sample({
          lastPrice: 100.6,
          highestBidPrice: 100.5,
          highestBidQty: 80,
          highestOfferPrice: 100.6,
          highestOfferQty: 80,
        }),
        sample({
          lastPrice: 100.2,
          touched: "highest_bid",
          highestBidPrice: 100.2,
          highestBidQty: 90,
          highestOfferPrice: 100.3,
          highestOfferQty: 90,
        }),
      ],
      true,
    );
    expect(decision.side).toBe("SELL");
    expect(decision.pathClimb).toBe("SELL");
  });

  it("stays flat when the touch count and the climb disagree", () => {
    const decision = evaluateDeeppro4Samples(
      [
        sample({
          lastPrice: 101,
          touched: "highest_offer",
          highestBidPrice: 100.9,
          highestBidQty: 50,
          highestOfferPrice: 101,
          highestOfferQty: 50,
        }),
        sample({
          lastPrice: 100.5,
          touched: "highest_offer",
          highestBidPrice: 100.4,
          highestBidQty: 50,
          highestOfferPrice: 100.5,
          highestOfferQty: 50,
        }),
        sample({
          lastPrice: 100,
          touched: "highest_bid",
          highestBidPrice: 100,
          highestBidQty: 50,
          highestOfferPrice: 100.1,
          highestOfferQty: 50,
        }),
      ],
      true,
    );
    expect(decision.pathTouch).toBe("BUY");
    expect(decision.pathClimb).toBe("SELL");
    expect(decision.side).toBeNull();
  });

  it("counts a both-touch toward both sides so it cannot create a lead", () => {
    const decision = evaluateDeeppro4Samples(
      [
        sample({ lastPrice: 10, touched: "both" }),
        sample({ lastPrice: 10, touched: "both" }),
      ],
      true,
    );
    expect(decision.bidTouches).toBe(2);
    expect(decision.offerTouches).toBe(2);
    expect(decision.side).toBeNull();
  });

  it("does not signal before the 5-minute window is complete", () => {
    const decision = evaluateDeeppro4Samples(
      [
        sample({ lastPrice: 100, touched: "highest_offer" }),
        sample({ lastPrice: 101, touched: "highest_offer" }),
      ],
      false,
    );
    expect(decision.offerTouches).toBe(2);
    expect(decision.side).toBeNull();
  });
});
