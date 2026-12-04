import { describe, expect, it } from "vitest";

import { config } from "../../src/config.js";
import {
  assessDeeppro3Window,
  candleTouchSide,
  evaluateDeeppro3Day,
  evaluateDeeppro3Decision,
} from "../../src/rules/deeppro3Decision.js";
import type { IndicatorSnapshot } from "../../src/types.js";

const DATE = "2026-12-04";

function bar(
  hour: number,
  minute: number,
  open: number,
  high: number,
  low: number,
  close: number,
  upper: number,
  lower: number,
): IndicatorSnapshot {
  return {
    timestamp: new Date(
      `${DATE}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+05:30`,
    ),
    open,
    high,
    low,
    close,
    bollinger: { upper, middle: (upper + lower) / 2, lower },
    rsi: 50,
    macd: { macdLine: 0, signalLine: 0, histogram: 0 },
  };
}

function buyWindow(): IndicatorSnapshot[] {
  return [
    bar(10, 11, 100, 100.2, 99.0, 99.5, 110, 90),
    bar(10, 12, 99.6, 99.8, 98.8, 99.4, 110, 90),
    bar(10, 13, 99.5, 101.2, 99.4, 100.8, 101.0, 90),
    bar(10, 14, 100.9, 101.1, 100.0, 100.8, 101.05, 90),
    bar(10, 15, 101.0, 102.2, 100.9, 102.0, 102.0, 90),
  ];
}

function sellWindow(): IndicatorSnapshot[] {
  return [
    bar(10, 11, 102, 103.2, 101.9, 101.2, 120, 90),
    bar(10, 12, 101.0, 102.0, 100.8, 100.4, 120, 100.7),
    bar(10, 13, 100.2, 101.0, 100.0, 99.5, 120, 100.1),
    bar(10, 14, 99.4, 100.2, 99.2, 99.0, 120, 90),
    bar(10, 15, 98.8, 99.6, 98.6, 98.2, 120, 98.7),
  ];
}

describe("candleTouchSide", () => {
  it("calls BID when the bar reaches farther below the open", () => {
    expect(candleTouchSide({ open: 100, high: 100.2, low: 99 })).toBe("BID");
  });

  it("calls OFFER when the bar reaches farther above the open", () => {
    expect(candleTouchSide({ open: 100, high: 101.2, low: 99.9 })).toBe("OFFER");
  });

  it("skips an equal reach", () => {
    expect(candleTouchSide({ open: 100, high: 101, low: 99 })).toBeNull();
  });
});

describe("assessDeeppro3Window", () => {
  it("buys when BID touches lead both graphs, BB upper leads, and price climbs", () => {
    const assessment = assessDeeppro3Window(buyWindow(), DATE);
    expect(assessment.ready).toBe(true);
    expect(assessment.stockAfter).toEqual({ bid: 3, offer: 1 });
    expect(assessment.stockTime).toEqual({ bid: 3, offer: 2 });
    expect(assessment.bbUpper).toBe(3);
    expect(assessment.bbLower).toBe(0);
    expect(assessment.climbing).toBe(true);
    expect(assessment.side).toBe("BUY");
    expect(assessment.entryTimeIst).toBe("10:15");
  });

  it("sells when OFFER touches lead, BB lower leads, and price falls", () => {
    const assessment = assessDeeppro3Window(sellWindow(), DATE);
    expect(assessment.stockAfter).toEqual({ bid: 0, offer: 4 });
    expect(assessment.stockTime).toEqual({ bid: 0, offer: 5 });
    expect(assessment.bbLower).toBeGreaterThan(assessment.bbUpper);
    expect(assessment.falling).toBe(true);
    expect(assessment.side).toBe("SELL");
  });

  it("waits until every 1-minute bar in the selected window exists", () => {
    const assessment = assessDeeppro3Window(buyWindow().slice(0, 4), DATE);
    expect(assessment.ready).toBe(false);
    expect(assessment.side).toBeNull();
  });

  it("ignores candles after the simulator bar", () => {
    const window = buyWindow();
    const later = bar(10, 30, 102, 102.6, 101.6, 102.4, 110, 90);
    const assessment = assessDeeppro3Window([...window, later], DATE, window[4]);
    expect(assessment.stockAfter).toEqual({ bid: 3, offer: 1 });
    expect(assessment.side).toBe("BUY");
    expect(assessment.entryTimeIst).toBe("10:15");
  });

  it("does not buy when BB lower proximity leads", () => {
    const bars = buyWindow();
    bars[0] = bar(10, 11, 100, 100.2, 99.0, 99.5, 200, 99.1);
    for (const index of [1, 2, 3, 4]) {
      const current = bars[index]!;
      bars[index] = {
        ...current,
        bollinger: { ...current.bollinger, upper: 200 },
      };
    }
    expect(assessDeeppro3Window(bars, DATE).side).toBeNull();
  });

  it("does not buy when the time graph has more OFFER touches", () => {
    const bars = buyWindow();
    bars[0] = bar(10, 11, 99.2, 100.4, 99.1, 99.5, 110, 90);
    bars[1] = bar(10, 12, 99.2, 100.2, 99.1, 99.4, 110, 90);
    const assessment = assessDeeppro3Window(bars, DATE);
    expect(assessment.climbing).toBe(true);
    expect(assessment.stockTime.offer).toBeGreaterThan(assessment.stockTime.bid);
    expect(assessment.side).toBeNull();
  });
});

describe("evaluateDeeppro3Day", () => {
  it("enters BUY at 10:15 and squares off on the next favourable mid", () => {
    const snapshots = [
      ...buyWindow(),
      bar(10, 16, 102, 102.6, 101.6, 102.4, 110, 90),
    ];
    const day = evaluateDeeppro3Day(snapshots, DATE);
    expect(day.signals).toHaveLength(1);
    const signal = day.signals[0]!;
    expect(signal.side).toBe("BUY");
    expect(signal.timeIst).toBe("10:15");
    expect(signal.price).toBeCloseTo(101.55, 2);
    expect(signal.exit?.exitReason).toBe("target");
    expect(signal.exit?.timeIst).toBe("10:16");
    expect(signal.exit?.targetHit).toBe(true);
  });

  it("arms breakeven at 0.3% and exits when mid returns to entry", () => {
    const snapshots = [
      ...buyWindow(),
      bar(10, 16, 101.8, 102.1, 101.7, 101.9, 110, 90),
      bar(10, 17, 101.6, 101.7, 101.3, 101.5, 110, 90),
    ];
    const signal = evaluateDeeppro3Day(snapshots, DATE).signals[0]!;
    expect(signal.exit?.exitReason).toBe("breakeven");
    expect(signal.exit?.timeIst).toBe("10:17");
    expect(signal.exit?.breakevenArmPct).toBe(config.deeppro3.breakevenArmPct);
  });

  it("stays open before 15:00 when the target is not hit", () => {
    const signal = evaluateDeeppro3Day(buyWindow(), DATE).signals[0]!;
    expect(signal.exit).toBeNull();
  });

  it("forces an exit on the 15:00 candle", () => {
    const snapshots = [
      ...buyWindow(),
      bar(11, 0, 101.5, 101.7, 101.4, 101.55, 110, 90),
      bar(15, 0, 101.5, 101.7, 101.4, 101.55, 110, 90),
    ];
    const brokenHour = assessDeeppro3Window(snapshots, DATE, snapshots[5]);
    expect(brokenHour.ready).toBe(false);
    const day = evaluateDeeppro3Day(snapshots, DATE);
    expect(day.signals).toHaveLength(1);
    const signal = day.signals[0]!;
    expect(signal.timeIst).toBe("10:15");
    expect(signal.exit?.exitReason).toBe("eod");
    expect(signal.exit?.timeIst).toBe("15:00");
    expect(signal.exit?.targetHit).toBe(false);
  });

  it("returns a simulator decision for the watchlist path", () => {
    const decision = evaluateDeeppro3Decision(sellWindow(), DATE);
    expect(decision?.decision).toBe("SELL");
    expect(decision?.signals[0]?.scenarioKey).toBe("deeppro3 sell 5m");
    expect(decision?.signals[0]?.timeIst).toBe("10:15");
  });

  it("uses the last 5 one-minute bars ending at the simulator time", () => {
    const window = [
      bar(12, 11, 100, 100.2, 99.0, 99.5, 110, 90),
      bar(12, 12, 99.6, 99.8, 98.8, 99.4, 110, 90),
      bar(12, 13, 99.5, 101.2, 99.4, 100.8, 101.0, 90),
      bar(12, 14, 100.9, 101.1, 100.0, 100.8, 101.05, 90),
      bar(12, 15, 101.0, 102.2, 100.9, 102.0, 102.0, 90),
    ];
    const ready = assessDeeppro3Window(window, DATE, undefined, 5);
    expect(ready.windowStartIst).toBe("12:11");
    expect(ready.windowEndIst).toBe("12:15");
    expect(ready.side).toBe("BUY");

    const tooEarly = assessDeeppro3Window(window.slice(0, 4), DATE, undefined, 5);
    expect(tooEarly.ready).toBe(false);

    const day = evaluateDeeppro3Day(window, DATE, { lookbackMinutes: 5 });
    expect(day.signals).toHaveLength(1);
    expect(day.signals[0]?.timeIst).toBe("12:15");
    expect(day.signals[0]?.scenarioKey).toBe("buy_5m");
  });

  it("suggests BUY from the last 1 minute when that candle qualifies", () => {
    const minute = [bar(10, 20, 100, 100.2, 99.0, 100.8, 100.1, 90)];
    const assessment = assessDeeppro3Window(minute, DATE, undefined, 1);
    expect(assessment.ready).toBe(true);
    expect(assessment.stockAfter).toEqual({ bid: 1, offer: 0 });
    expect(assessment.climbing).toBe(true);
    expect(assessment.side).toBe("BUY");

    const day = evaluateDeeppro3Day(minute, DATE, { lookbackMinutes: 1 });
    expect(day.signals[0]?.scenarioKey).toBe("buy_1m");
    expect(day.signals[0]?.timeIst).toBe("10:20");
  });

  it("changes the suggestion when the window selector changes", () => {
    const bars = buyWindow();
    expect(assessDeeppro3Window(bars, DATE, undefined, 5).side).toBe("BUY");
    const lastMinute = assessDeeppro3Window(bars, DATE, bars[4], 1);
    expect(lastMinute.ready).toBe(true);
    expect(lastMinute.side).toBeNull();
  });

  it("reads the last 10 one-minute bars when that window is selected", () => {
    const ten = [
      bar(10, 6, 100, 100.2, 99.0, 99.5, 110, 90),
      bar(10, 7, 99.6, 99.8, 98.8, 99.4, 110, 90),
      bar(10, 8, 99.5, 101.2, 99.4, 100.8, 101.0, 90),
      bar(10, 9, 100.9, 101.1, 100.0, 100.8, 101.05, 90),
      bar(10, 10, 101.0, 102.2, 100.9, 101.4, 102.0, 90),
      ...buyWindow(),
    ];
    expect(assessDeeppro3Window(ten.slice(0, 9), DATE, undefined, 10).ready).toBe(false);
    const ready = assessDeeppro3Window(ten, DATE, undefined, 10);
    expect(ready.windowStartIst).toBe("10:06");
    expect(ready.windowEndIst).toBe("10:15");
    expect(ready.side).toBe("BUY");
    expect(evaluateDeeppro3Day(ten, DATE, { lookbackMinutes: 10 }).signals[0]?.scenarioKey).toBe(
      "buy_10m",
    );
  });
});
