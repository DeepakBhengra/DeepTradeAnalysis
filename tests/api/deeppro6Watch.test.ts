import { describe, expect, it } from "vitest";
import {
  buildDeeppro6DayScanPayload,
  createDeeppro5Watch,
  resetDeeppro6WatchForTests,
} from "../../src/api/deeppro5Watch.js";
import type { KiteQuote } from "../../src/data/quoteFeed.js";
import type { Deeppro5Candle } from "../../src/rules/deeppro5Decision.js";
import type { SectorWatchlistEntry } from "../../src/symbols/sectorWatchlist.js";

const START = Date.parse("2026-12-15T04:37:00.000Z");
const DEADLINE = Date.parse("2026-12-15T04:55:00.000Z");
const FIVE = 5 * 60 * 1000;
const FIRST_OPEN = Date.parse("2026-12-15T04:40:00.000Z");

function book(last: number): KiteQuote {
  return {
    lastPrice: last,
    buyQuantity: 10,
    sellQuantity: 10,
    bids: [{ price: last, orders: 1, quantity: 10 }],
    asks: [{ price: last + 0.5, orders: 1, quantity: 10 }],
  };
}

function upperRun(): Deeppro5Candle[] {
  return [0, 1, 2, 3, 4, 5].map((step) => ({
    openMs: FIRST_OPEN + step * FIVE,
    open: 100,
    high: 104 + step,
    low: 99.5,
    close: 101 + step,
    bbUpper: 102,
    bbLower: 98,
  }));
}

function lowerRun(): Deeppro5Candle[] {
  return [0, 1, 2].map((step) => ({
    openMs: FIRST_OPEN + step * FIVE,
    open: 200,
    high: 200.4,
    low: 196,
    close: 198,
    bbUpper: 202,
    bbLower: 197.5,
  }));
}

const WATCHLIST: SectorWatchlistEntry[] = [
  { tradingSymbol: "INFY", sector: "IT" },
  { tradingSymbol: "TCS", sector: "IT" },
];

describe("deeppro6 watch", () => {
  it("starts from Run Scan without using the order book step", () => {
    resetDeeppro6WatchForTests();
    const started = buildDeeppro6DayScanPayload({
      date: "2026-12-15",
      minutes: 5,
      action: "start",
      now: new Date("2026-12-15T07:11:00.000Z"),
    });
    expect(started.deeppro6?.phase).toBe("collecting");
    expect(started.deeppro6?.note).toContain("Deeppro6");
    expect(started.trades).toEqual([]);
    resetDeeppro6WatchForTests();
  });

  it("buys three green upper candles and sells three red lower candles", async () => {
    let clock = START;
    const watch = createDeeppro5Watch({
      date: "2026-12-15",
      minutes: 5,
      rule: "deeppro6",
      now: () => clock,
      watchlist: WATCHLIST,
      fetchQuotes: async () => ({
        "NSE:INFY": book(101),
        "NSE:TCS": book(198),
      }),
      fetchCandles: async (entry) => (entry.tradingSymbol === "INFY" ? upperRun() : lowerRun()),
    });
    await watch.sampleOnce();
    expect(
      watch.toPayload({ now: new Date(clock) }).deeppro6?.phase,
    ).toBe("collecting");
    clock = DEADLINE;
    await watch.sampleOnce();
    const payload = watch.toPayload({
      profitPct: 0.6,
      stopLossPct: 0.3,
      now: new Date(DEADLINE),
    });
    expect(payload.deeppro6?.phase).toBe("collecting");
    expect(payload.deeppro6?.note).toContain("window 2");
    expect(payload.deeppro6?.note).toContain("1 buy, 1 sell sent");
    expect(payload.deeppro5).toBeUndefined();
    const infy = payload.entries.find((entry) => entry.tradingSymbol === "INFY");
    const tcs = payload.entries.find((entry) => entry.tradingSymbol === "TCS");
    expect(infy?.side).toBe("BUY");
    expect(infy?.strategy).toBe("deeppro6");
    expect(infy?.bbMatchType).toBe("crossed");
    expect(infy?.scenarioNumber).toBe(1);
    expect(tcs?.side).toBe("SELL");
    expect(payload.exits).toEqual([]);
  });

  it("keeps the first entry's profit exit and adds the next window", async () => {
    let clock = START;
    const quotes: Record<string, ReturnType<typeof book>> = {
      "NSE:INFY": book(101),
      "NSE:TCS": book(198),
    };
    const watch = createDeeppro5Watch({
      date: "2026-12-15",
      minutes: 5,
      rule: "deeppro6",
      now: () => clock,
      watchlist: WATCHLIST,
      fetchQuotes: async () => quotes,
      fetchCandles: async (entry) => (entry.tradingSymbol === "INFY" ? upperRun() : lowerRun()),
    });
    await watch.sampleOnce();
    clock = DEADLINE;
    await watch.sampleOnce();
    quotes["NSE:INFY"] = book(102);
    clock = DEADLINE + 5_000;
    await watch.sampleOnce();
    const mid = watch.toPayload({
      profitPct: 0.6,
      stopLossPct: 0.3,
      now: new Date(clock),
    });
    const first = mid.entries.find((entry) => entry.tradingSymbol === "INFY");
    expect(first?.exitReason).toBe("target");
    expect(first?.exitTimeIst).toBeTruthy();
    expect(mid.deeppro6?.phase).toBe("collecting");

    clock = DEADLINE + 15 * 60 * 1000;
    await watch.sampleOnce();
    const next = watch.toPayload({
      profitPct: 0.6,
      stopLossPct: 0.3,
      now: new Date(clock),
    });
    const infyWindows = next.entries.filter((entry) => entry.tradingSymbol === "INFY");
    expect(infyWindows.map((entry) => entry.scenarioNumber)).toEqual([1]);
    expect(infyWindows[0]?.exitTimeIst).toBe(first?.exitTimeIst);
    expect(next.deeppro6?.note).toContain("window 3");
  });

  it("does not trigger the same stock again at exactly 15 minutes", async () => {
    let clock = START;
    const watch = createDeeppro5Watch({
      date: "2026-12-15",
      minutes: 5,
      rule: "deeppro6",
      now: () => clock,
      watchlist: WATCHLIST.slice(0, 1),
      fetchQuotes: async () => ({ "NSE:INFY": book(101) }),
      fetchCandles: async () => upperRun(),
    });
    await watch.sampleOnce();
    clock = DEADLINE;
    await watch.sampleOnce();
    clock = DEADLINE + 4 * 60 * 1000;
    await watch.sampleOnce();
    clock = DEADLINE + 15 * 60 * 1000;
    await watch.sampleOnce();
    clock = DEADLINE + 15 * 60 * 1000 + 5_000;
    await watch.sampleOnce();
    const names = watch
      .toPayload({ now: new Date(clock) })
      .entries.filter((entry) => entry.tradingSymbol === "INFY");
    expect(names).toHaveLength(1);
    expect(names[0]?.entryTimeIst).toBe("10:25");
  });

  it("stops opening windows once the next three candles would pass 15:30 IST", async () => {
    const start = Date.parse("2026-12-15T09:45:00.000Z");
    const deadline = Date.parse("2026-12-15T10:00:00.000Z");
    let clock = start;
    const watch = createDeeppro5Watch({
      date: "2026-12-15",
      minutes: 5,
      rule: "deeppro6",
      now: () => clock,
      watchlist: WATCHLIST.slice(0, 1),
      fetchQuotes: async () => ({ "NSE:INFY": book(101) }),
      fetchCandles: async () =>
        [0, 1, 2].map((step) => ({
          openMs: start + step * FIVE,
          open: 100,
          high: 104,
          low: 99.5,
          close: 101,
          bbUpper: 102,
          bbLower: 98,
        })),
    });
    await watch.sampleOnce();
    clock = deadline;
    await watch.sampleOnce();
    const payload = watch.toPayload({ now: new Date(clock) });
    expect(payload.deeppro6?.phase).toBe("signaled");
    expect(payload.deeppro6?.note).toContain("session complete");
    expect(payload.entries).toHaveLength(1);
  });
});