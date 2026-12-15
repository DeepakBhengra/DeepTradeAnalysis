import { describe, expect, it } from "vitest";
import {
  buildDeeppro5DayScanPayload,
  createDeeppro5Watch,
  readDeeppro5Simulation,
  resetDeeppro5WatchForTests,
} from "../../src/api/deeppro5Watch.js";
import type { KiteQuote } from "../../src/data/quoteFeed.js";
import type { Deeppro5Candle } from "../../src/rules/deeppro5Decision.js";
import type { SectorWatchlistEntry } from "../../src/symbols/sectorWatchlist.js";

const START = Date.parse("2026-12-15T04:37:00.000Z");
const DEADLINE = Date.parse("2026-12-15T04:55:00.000Z");
const FIVE = 5 * 60 * 1000;
const FIRST_OPEN = Date.parse("2026-12-15T04:40:00.000Z");

function book(
  last: number,
  bidPrice: number,
  bidQty: number,
  offerPrice: number,
  offerQty: number,
): KiteQuote {
  return {
    lastPrice: last,
    buyQuantity: bidQty,
    sellQuantity: offerQty,
    bids: [{ price: bidPrice, orders: 1, quantity: bidQty }],
    asks: [{ price: offerPrice, orders: 1, quantity: offerQty }],
  };
}

function upperRun(): Deeppro5Candle[] {
  return [0, 1, 2].map((step) => ({
    openMs: FIRST_OPEN + step * FIVE,
    open: 100,
    high: 102,
    low: 99.5,
    close: 101,
    bbUpper: 101.5,
    bbLower: 98,
  }));
}

function lowerRun(): Deeppro5Candle[] {
  return [0, 1, 2].map((step) => ({
    openMs: FIRST_OPEN + step * FIVE,
    open: 200,
    high: 200.4,
    low: 197,
    close: 198,
    bbUpper: 202,
    bbLower: 198.5,
  }));
}

const WATCHLIST: SectorWatchlistEntry[] = [
  { tradingSymbol: "INFY", sector: "IT" },
  { tradingSymbol: "TCS", sector: "IT" },
];

describe("deeppro5 watch", () => {
  it("starts a live watch from Run Scan and stop ends it", () => {
    resetDeeppro5WatchForTests();
    const now = new Date("2026-12-15T07:11:00.000Z");
    const started = buildDeeppro5DayScanPayload({
      date: "2026-12-15",
      minutes: 10,
      action: "start",
      now,
    });
    expect(started.deeppro5?.phase).toBe("collecting");
    expect(started.deeppro5?.minutes).toBe(10);
    expect(started.deeppro5?.note).toContain("10m");
    expect(started.trades).toEqual([]);

    const stopped = buildDeeppro5DayScanPayload({
      date: "2026-12-15",
      minutes: 10,
      action: "stop",
      now,
    });
    expect(stopped.deeppro5?.phase).toBe("idle");
    expect(stopped.trades).toEqual([]);
    resetDeeppro5WatchForTests();
  });

  it("reads the selected candle size when no watch is running", () => {
    resetDeeppro5WatchForTests();
    const payload = buildDeeppro5DayScanPayload({
      date: "2026-12-15",
      minutes: "15",
      now: new Date("2026-12-15T04:37:00.000Z"),
    });
    expect(payload.date).toBe("2026-12-15");
    expect(payload.trades).toEqual([]);
    expect(payload.summary.totalSignals).toBe(0);
  });

  it("returns no trades for a past date", () => {
    resetDeeppro5WatchForTests();
    const payload = readDeeppro5Simulation({
      date: "2020-01-02",
      action: "start",
      minutes: 5,
      now: new Date("2026-12-15T04:37:00.000Z"),
    });
    expect(payload.deeppro5?.phase).toBe("historical");
    expect(payload.entries).toEqual([]);
  });

  it("names the stocks in the quote batch while that batch is being read", async () => {
    let seen: string[] = [];
    let watch: ReturnType<typeof createDeeppro5Watch>;
    watch = createDeeppro5Watch({
      date: "2026-12-15",
      minutes: 5,
      now: () => START,
      watchlist: WATCHLIST,
      fetchQuotes: async () => {
        seen = watch.toPayload({ now: new Date(START) }).deeppro5?.readingSymbols ?? [];
        return {
          "NSE:INFY": book(100, 100, 500, 101, 10),
          "NSE:TCS": book(200, 199, 10, 200, 800),
        };
      },
      fetchCandles: async () => upperRun(),
    });
    await watch.sampleOnce();
    expect(seen).toEqual(["INFY", "TCS"]);
    expect(watch.toPayload({ now: new Date(START) }).deeppro5?.activity).toBe("watching");
  });

  it("signals after three 5-minute candles and exits on profit % and stop-loss %", async () => {
    const steps = [
      {
        INFY: book(100, 100, 500, 101, 10),
        TCS: book(200, 199, 10, 200, 800),
      },
      {
        INFY: book(100.4, 100.4, 500, 101, 10),
        TCS: book(199.4, 198, 10, 199.4, 800),
      },
      {
        INFY: book(100.8, 100.8, 500, 101, 10),
        TCS: book(198.8, 197, 10, 198.8, 800),
      },
      {
        INFY: book(102, 101.8, 500, 102.2, 10),
        TCS: book(200, 199, 10, 200.2, 800),
      },
    ];
    let step = 0;
    let clock = START;
    const watch = createDeeppro5Watch({
      date: "2026-12-15",
      minutes: 5,
      now: () => clock,
      watchlist: WATCHLIST,
      fetchQuotes: async (symbols) => {
        const row = steps[Math.min(step, steps.length - 1)]!;
        const mapped: Record<string, KiteQuote> = {};
        for (const symbol of symbols) {
          const name = symbol.replace(/^NSE:/, "") as "INFY" | "TCS";
          mapped[symbol] = row[name];
        }
        return mapped;
      },
      fetchCandles: async (entry) => (entry.tradingSymbol === "INFY" ? upperRun() : lowerRun()),
    });

    await watch.sampleOnce();
    step = 1;
    clock = START + 9 * 60 * 1000;
    await watch.sampleOnce();
    const early = watch.toPayload({
      profitPct: 0.45,
      stopLossPct: 0.4,
      now: new Date(clock),
    });
    expect(early.deeppro5?.phase).toBe("collecting");
    expect(early.deeppro5?.sampledNames.sort()).toEqual(["INFY", "TCS"]);
    expect(early.deeppro5?.readingSymbols).toEqual([]);
    expect(early.entries).toEqual([]);

    step = 2;
    clock = DEADLINE;
    await watch.sampleOnce();
    const mid = watch.toPayload({
      profitPct: 0.45,
      stopLossPct: 0.4,
      now: new Date(clock),
    });
    expect(mid.deeppro5?.phase).toBe("signaled");
    expect(mid.entries.map((entry) => `${entry.tradingSymbol}:${entry.side}`).sort()).toEqual([
      "INFY:BUY",
      "TCS:SELL",
    ]);
    expect(mid.exits).toEqual([]);

    step = 3;
    clock = DEADLINE + 60_000;
    await watch.sampleOnce();
    const done = watch.toPayload({
      profitPct: 0.45,
      stopLossPct: 0.4,
      now: new Date(clock),
    });
    const infy = done.entries.find((entry) => entry.tradingSymbol === "INFY");
    const tcs = done.entries.find((entry) => entry.tradingSymbol === "TCS");
    expect(infy?.targetHit).toBe(true);
    expect(infy?.exitReason).toBe("target");
    expect(tcs?.stopLossHit).toBe(true);
    expect(tcs?.exitReason).toBe("stop_loss");
    expect(done.exits).toHaveLength(2);
  });
});
