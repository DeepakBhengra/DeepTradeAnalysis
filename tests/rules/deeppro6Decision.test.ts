import { describe, expect, it } from "vitest";
import { evaluateDeeppro6 } from "../../src/rules/deeppro6Decision.js";
import type { Deeppro5Candle } from "../../src/rules/deeppro5Decision.js";

const FIVE = 5 * 60 * 1000;

function candle(partial: Partial<Deeppro5Candle> & Pick<Deeppro5Candle, "openMs">): Deeppro5Candle {
  return {
    open: 100,
    high: 101,
    low: 99,
    close: 100.5,
    bbUpper: 110,
    bbLower: 90,
    ...partial,
  };
}

function run(build: (openMs: number, step: number) => Deeppro5Candle): Deeppro5Candle[] {
  return [0, 1, 2].map((step) => build(step * FIVE, step));
}

describe("evaluateDeeppro6", () => {
  it("buys on three subsequent green candles that crossed the upper band", () => {
    const decision = evaluateDeeppro6({
      minutes: 5,
      windowComplete: true,
      candles: run((openMs, step) =>
        candle({
          openMs,
          open: 100,
          close: 101 + step,
          high: 104 + step,
          bbUpper: 102,
        }),
      ),
    });
    expect(decision.side).toBe("BUY");
    expect(decision.upperRun).toBe(true);
    expect(decision.matchType).toBe("crossed");
    expect(decision.bestCrossPct).toBeGreaterThan(1);
    expect(decision.reason).toContain("strongest upper cross");
  });

  it("buys when the highs only close within 0.30% of the upper band", () => {
    const decision = evaluateDeeppro6({
      minutes: 5,
      windowComplete: true,
      candles: run((openMs) =>
        candle({
          openMs,
          open: 100,
          close: 101,
          high: 101.8,
          bbUpper: 101.9,
        }),
      ),
    });
    expect(decision.side).toBe("BUY");
    expect(decision.matchType).toBe("close");
    expect(decision.bestCrossPct).toBeNull();
  });

  it("does not buy when a green candle is far from the upper band", () => {
    const candles = run((openMs) =>
      candle({
        openMs,
        open: 100,
        close: 101,
        high: 102,
        bbUpper: 101.5,
      }),
    );
    candles[1] = { ...candles[1]!, high: 100.2, bbUpper: 110 };
    const decision = evaluateDeeppro6({
      minutes: 5,
      windowComplete: true,
      candles,
    });
    expect(decision.side).toBeNull();
    expect(decision.upperRun).toBe(false);
  });

  it("buys when a red candle in the row still crosses the upper band", () => {
    const candles = run((openMs) =>
      candle({
        openMs,
        open: 100,
        close: 101,
        high: 103,
        bbUpper: 102,
      }),
    );
    candles[1] = { ...candles[1]!, open: 101, close: 100 };
    const decision = evaluateDeeppro6({
      minutes: 5,
      windowComplete: true,
      candles,
    });
    expect(decision.side).toBe("BUY");
    expect(decision.upperRun).toBe(true);
  });

  it("does not buy when the middle candle is a doji", () => {
    const candles = run((openMs) =>
      candle({
        openMs,
        open: 100,
        close: 101,
        high: 103,
        bbUpper: 102,
      }),
    );
    candles[1] = { ...candles[1]!, open: 101, close: 101 };
    const decision = evaluateDeeppro6({
      minutes: 5,
      windowComplete: true,
      candles,
    });
    expect(decision.side).toBeNull();
  });

  it("sells on three subsequent red candles that crossed the lower band", () => {
    const decision = evaluateDeeppro6({
      minutes: 5,
      windowComplete: true,
      candles: run((openMs) =>
        candle({
          openMs,
          open: 100,
          close: 98,
          low: 96,
          high: 100.2,
          bbLower: 97.5,
        }),
      ),
    });
    expect(decision.side).toBe("SELL");
    expect(decision.lowerRun).toBe(true);
    expect(decision.matchType).toBe("crossed");
    expect(decision.bestCrossPct).toBeGreaterThan(0);
  });

  it("sells when a green candle in the row crosses the lower band", () => {
    const candles = run((openMs) =>
      candle({
        openMs,
        open: 100,
        close: 98,
        low: 96,
        high: 100.2,
        bbLower: 97.5,
      }),
    );
    candles[1] = { ...candles[1]!, open: 97, close: 99 };
    const decision = evaluateDeeppro6({
      minutes: 5,
      windowComplete: true,
      candles,
    });
    expect(decision.side).toBe("SELL");
  });

  it("sells when the lows only close within 0.30% of the lower band", () => {
    const decision = evaluateDeeppro6({
      minutes: 10,
      windowComplete: true,
      candles: [0, 1, 2].map((step) =>
        candle({
          openMs: step * 10 * 60 * 1000,
          open: 100,
          close: 99,
          low: 98.2,
          high: 100.1,
          bbLower: 98.1,
        }),
      ),
    });
    expect(decision.side).toBe("SELL");
    expect(decision.matchType).toBe("close");
  });

  it("stays flat when both a green upper run and a red lower run are present", () => {
    const green = run((openMs) =>
      candle({
        openMs,
        open: 100,
        close: 102,
        high: 104,
        bbUpper: 103,
      }),
    );
    const red = [3, 4, 5].map((step) =>
      candle({
        openMs: step * FIVE,
        open: 100,
        close: 98,
        low: 96,
        bbLower: 97,
      }),
    );
    const decision = evaluateDeeppro6({
      minutes: 5,
      windowComplete: true,
      candles: [...green, ...red],
    });
    expect(decision.side).toBeNull();
    expect(decision.upperRun).toBe(true);
    expect(decision.lowerRun).toBe(true);
  });

  it("stays flat until the three candles are complete", () => {
    const decision = evaluateDeeppro6({
      minutes: 5,
      windowComplete: false,
      candles: run((openMs) =>
        candle({
          openMs,
          open: 100,
          close: 102,
          high: 104,
          bbUpper: 103,
        }),
      ),
    });
    expect(decision.side).toBeNull();
    expect(decision.reason).toContain("Still collecting");
  });
});
