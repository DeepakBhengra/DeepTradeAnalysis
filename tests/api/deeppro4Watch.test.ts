import { describe, expect, it } from "vitest";
import {
  createDeeppro4Watch,
  readDeeppro4Simulation,
  resetDeeppro4WatchForTests,
  setDeeppro4WatchForTests,
} from "../../src/api/deeppro4Watch.js";
import type { KiteQuote } from "../../src/data/quoteFeed.js";
import type { SectorWatchlistEntry } from "../../src/symbols/sectorWatchlist.js";

const WINDOW_MS = 5 * 60 * 1000;
const START = 1_700_000_000_000;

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

const WATCHLIST: SectorWatchlistEntry[] = [
  { tradingSymbol: "INFY", sector: "IT" },
  { tradingSymbol: "TCS", sector: "IT" },
];

describe("deeppro4 watch", () => {
  it("returns no trades for a past date and does not start a live watch", () => {
    resetDeeppro4WatchForTests();
    const payload = readDeeppro4Simulation({
      date: "2020-01-02",
      action: "start",
      now: new Date("2026-12-08T05:00:00Z"),
    });
    expect(payload.deeppro4?.phase).toBe("historical");
    expect(payload.entries).toEqual([]);
  });

  it("signals after 5 minutes and exits on profit % and stop-loss %", async () => {
    const steps = [
      {
        INFY: book(100, 99, 500, 100, 10),
        TCS: book(200, 200, 10, 201, 800),
      },
      {
        INFY: book(100.4, 100.4, 500, 101, 10),
        TCS: book(199.6, 199, 10, 199.6, 800),
      },
      {
        INFY: book(101, 100.2, 500, 101, 10),
        TCS: book(199, 199, 10, 200, 800),
      },
      {
        INFY: book(102, 101.8, 500, 102, 10),
        TCS: book(200, 200, 10, 201, 800),
      },
    ];
    let step = 0;
    let clock = START;
    const watch = createDeeppro4Watch({
      date: "2026-12-08",
      now: () => clock,
      watchlist: WATCHLIST,
      windowMs: WINDOW_MS,
      fetchQuotes: async (symbols) => {
        const row = steps[Math.min(step, steps.length - 1)]!;
        const mapped: Record<string, KiteQuote> = {};
        for (const symbol of symbols) {
          const name = symbol.replace(/^NSE:/, "") as "INFY" | "TCS";
          mapped[symbol] = row[name];
        }
        return mapped;
      },
    });

    await watch.sampleOnce();
    step = 1;
    clock = START + 60_000;
    await watch.sampleOnce();
    step = 2;
    clock = START + WINDOW_MS;
    await watch.sampleOnce();

    const mid = watch.toPayload({
      profitPct: 0.45,
      stopLossPct: 0.4,
      now: new Date(clock),
    });
    expect(mid.deeppro4?.phase).toBe("signaled");
    expect(mid.entries.map((entry) => `${entry.tradingSymbol}:${entry.side}`).sort()).toEqual([
      "INFY:BUY",
      "TCS:SELL",
    ]);
    expect(mid.exits).toEqual([]);
    expect(mid.entries.find((entry) => entry.tradingSymbol === "INFY")?.entryPrice).toBe(101);

    step = 3;
    clock = START + WINDOW_MS + 60_000;
    await watch.sampleOnce();
    const done = watch.toPayload({
      profitPct: 0.45,
      stopLossPct: 0.4,
      now: new Date(clock),
    });
    const infy = done.entries.find((entry) => entry.tradingSymbol === "INFY");
    const tcs = done.entries.find((entry) => entry.tradingSymbol === "TCS");
    expect(infy?.targetHit).toBe(true);
    expect(infy?.stopLossHit).toBe(false);
    expect(infy?.exitPrice).toBe(102);
    expect(tcs?.stopLossHit).toBe(true);
    expect(tcs?.exitPrice).toBe(200);
    expect(done.exits).toHaveLength(2);
    expect(done.summary.stopsHit).toBe(1);
    expect(done.summary.targetsHit).toBe(1);
  });

  it("resumes a paused watch on read and keeps the signals", async () => {
    resetDeeppro4WatchForTests();
    const steps = [
      {
        INFY: book(100, 99, 500, 100, 10),
        TCS: book(200, 200, 10, 201, 800),
      },
      {
        INFY: book(100.4, 100.4, 500, 101, 10),
        TCS: book(199.6, 199, 10, 199.6, 800),
      },
      {
        INFY: book(101, 100.2, 500, 101, 10),
        TCS: book(199, 199, 10, 200, 800),
      },
    ];
    let step = 0;
    let clock = START;
    const watch = createDeeppro4Watch({
      date: "2026-12-09",
      now: () => clock,
      watchlist: WATCHLIST,
      windowMs: WINDOW_MS,
      fetchQuotes: async (symbols) => {
        const row = steps[Math.min(step, steps.length - 1)]!;
        const mapped: Record<string, KiteQuote> = {};
        for (const symbol of symbols) {
          const name = symbol.replace(/^NSE:/, "") as "INFY" | "TCS";
          mapped[symbol] = row[name];
        }
        return mapped;
      },
    });

    await watch.sampleOnce();
    step = 1;
    clock = START + 60_000;
    await watch.sampleOnce();
    step = 2;
    clock = START + WINDOW_MS;
    await watch.sampleOnce();
    watch.stop();
    expect(watch.isRunning()).toBe(false);

    setDeeppro4WatchForTests(watch);
    const resumed = readDeeppro4Simulation({
      date: "2026-12-09",
      action: "read",
      now: new Date("2026-12-09T05:00:00Z"),
    });
    expect(watch.isRunning()).toBe(true);
    expect(resumed.entries.map((entry) => entry.tradingSymbol).sort()).toEqual([
      "INFY",
      "TCS",
    ]);

    const stopped = readDeeppro4Simulation({
      date: "2026-12-09",
      action: "stop",
      now: new Date("2026-12-09T05:00:00Z"),
    });
    expect(watch.isRunning()).toBe(false);
    expect(stopped.entries).toHaveLength(2);

    const afterStop = readDeeppro4Simulation({
      date: "2026-12-09",
      action: "read",
      now: new Date("2026-12-09T05:10:00Z"),
    });
    expect(watch.isRunning()).toBe(false);
    expect(afterStop.entries).toHaveLength(2);
    resetDeeppro4WatchForTests();
  });
});
