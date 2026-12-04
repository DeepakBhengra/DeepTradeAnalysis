import { describe, expect, it } from "vitest";

import {
  assessDeeppro3Window,
  candleTouchSide,
  evaluateDeeppro3Day,
  evaluateDeeppro3Decision,
  parseDeeppro3LookbackMinutes,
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
  it("does not open a trade from candle wicks", () => {
    const snapshots = [
      ...buyWindow(),
      bar(10, 16, 102, 102.6, 101.6, 102.4, 110, 90),
      bar(15, 0, 101.5, 101.7, 101.4, 101.55, 110, 90),
    ];
    expect(evaluateDeeppro3Day(snapshots, DATE).signals).toEqual([]);
    expect(evaluateDeeppro3Day(snapshots, DATE, { lookbackMinutes: 15 }).signals).toEqual([]);
    expect(evaluateDeeppro3Decision(sellWindow(), DATE)).toBeNull();
  });

  it("keeps 1, 5, and 15 minute watches and drops the old 10 minute option", () => {
    expect(parseDeeppro3LookbackMinutes(1)).toBe(1);
    expect(parseDeeppro3LookbackMinutes(5)).toBe(5);
    expect(parseDeeppro3LookbackMinutes(15)).toBe(15);
    expect(parseDeeppro3LookbackMinutes(10)).toBe(5);
  });
});
