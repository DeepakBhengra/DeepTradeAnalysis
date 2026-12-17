import { describe, expect, it } from "vitest";
import { replayDeeppro6Entries } from "../../src/rules/deeppro6Replay.js";
import type { IndicatorSnapshot } from "../../src/types.js";

const DATE = "2026-12-16";

function bar(
  time: string,
  prices: { open: number; high: number; low: number; close: number },
  bands: { upper: number; lower: number },
): IndicatorSnapshot {
  return {
    timestamp: new Date(`${DATE}T${time}:00+05:30`),
    open: prices.open,
    high: prices.high,
    low: prices.low,
    close: prices.close,
    bollinger: { upper: bands.upper, middle: 100, lower: bands.lower },
    rsi: 50,
    macd: { macdLine: 0, signalLine: 0, histogram: 0 },
  };
}

function upper(time: string, close = 101): IndicatorSnapshot {
  return bar(
    time,
    { open: 100, high: 104, low: 99.5, close },
    { upper: 102, lower: 98 },
  );
}

describe("replayDeeppro6Entries", () => {
  it("starts at 09:15 and has no entry until the third candle", () => {
    const snapshots = [upper("09:15"), upper("09:20"), upper("09:25")];
    const early = replayDeeppro6Entries({
      date: DATE,
      snapshots: snapshots.slice(0, 1),
      minutes: 5,
      profitPct: 0.5,
      stopLossPct: 0.3,
      simulatedTimeIst: "09:15",
      symbol: "INFY",
      tradingSymbol: "INFY",
      sector: "IT",
    });
    expect(early).toEqual([]);

    const ready = replayDeeppro6Entries({
      date: DATE,
      snapshots,
      minutes: 5,
      profitPct: 0.5,
      stopLossPct: 0.3,
      simulatedTimeIst: "09:25",
      symbol: "INFY",
      tradingSymbol: "INFY",
      sector: "IT",
    });
    expect(ready).toHaveLength(1);
    expect(ready[0]?.side).toBe("BUY");
    expect(ready[0]?.entryTimeIst).toBe("09:25");
    expect(ready[0]?.entryPrice).toBe(101);
    expect(ready[0]?.scenarioNumber).toBe(1);
    expect(ready[0]?.exitTimeIst).toBeNull();
  });

  it("keeps the next window when its entry is exactly 15 minutes later", () => {
    const snapshots = [
      upper("09:15"),
      upper("09:20"),
      upper("09:25"),
      upper("09:30"),
      upper("09:35"),
      upper("09:40"),
    ];
    const entries = replayDeeppro6Entries({
      date: DATE,
      snapshots,
      minutes: 5,
      profitPct: 0.5,
      stopLossPct: null,
      simulatedTimeIst: "09:40",
      symbol: "INFY",
      tradingSymbol: "INFY",
      sector: "IT",
    });
    expect(entries.map((entry) => entry.entryTimeIst)).toEqual(["09:25", "09:40"]);
  });

  it("does not trade a window that includes a doji", () => {
    const snapshots = [
      upper("09:15"),
      bar(
        "09:20",
        { open: 100, high: 104, low: 99.5, close: 100 },
        { upper: 102, lower: 98 },
      ),
      upper("09:25"),
    ];
    const entries = replayDeeppro6Entries({
      date: DATE,
      snapshots,
      minutes: 5,
      profitPct: 0.5,
      stopLossPct: null,
      simulatedTimeIst: "09:25",
      symbol: "INFY",
      tradingSymbol: "INFY",
      sector: "IT",
    });
    expect(entries).toEqual([]);
  });

  it("shows the profit exit only once the replay clock reaches that candle", () => {
    const snapshots = [
      upper("09:15"),
      upper("09:20"),
      upper("09:25", 100.2),
      upper("09:30", 101),
    ];
    const hidden = replayDeeppro6Entries({
      date: DATE,
      snapshots,
      minutes: 5,
      profitPct: 0.5,
      stopLossPct: null,
      simulatedTimeIst: "09:25",
      symbol: "INFY",
      tradingSymbol: "INFY",
      sector: "IT",
    });
    expect(hidden[0]?.exitTimeIst).toBeNull();

    const visible = replayDeeppro6Entries({
      date: DATE,
      snapshots,
      minutes: 5,
      profitPct: 0.5,
      stopLossPct: null,
      simulatedTimeIst: "09:30",
      symbol: "INFY",
      tradingSymbol: "INFY",
      sector: "IT",
    });
    expect(visible[0]?.exitTimeIst).toBe("09:30");
    expect(visible[0]?.exitPrice).toBe(101);
    expect(visible[0]?.targetHit).toBe(true);
    expect(visible[0]?.exitReason).toBe("target");
  });

  it("closes on the stop-loss before a later profit", () => {
    const snapshots = [
      upper("09:15"),
      upper("09:20"),
      upper("09:25", 100.2),
      upper("09:30", 99.5),
      upper("09:35", 102),
    ];
    const entries = replayDeeppro6Entries({
      date: DATE,
      snapshots,
      minutes: 5,
      profitPct: 0.5,
      stopLossPct: 0.3,
      simulatedTimeIst: "09:35",
      symbol: "INFY",
      tradingSymbol: "INFY",
      sector: "IT",
    });
    expect(entries[0]?.exitTimeIst).toBe("09:30");
    expect(entries[0]?.stopLossHit).toBe(true);
    expect(entries[0]?.targetHit).toBe(false);
  });
});
