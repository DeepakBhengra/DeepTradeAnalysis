import { describe, expect, it } from "vitest";

import type {
  DayScanSimulationExit,
  DayScanSimulationPayload,
  DayScanSimulationSignal,
} from "../types/backtest";
import { DAY_ORDER_INITIAL_CASH, ORDER_QUANTITY } from "../types/dayOrder";
import { netRealizedPnLAfterBrokerageCharges } from "./brokerageCharges";
import {
  applyDayOrderVisibleFrame,
  createInitialDayOrderPortfolio,
  closeDayOrderPositionAtMark,
  computeDayOrderPnL,
  dayOrderFillDisplayPnL,
  entrySignalKey,
  exitSignalKey,
  marksMapFromSimulation,
  processDayOrderTick,
  validateDayOrderRunSettings,
} from "./dayOrderEngine";

function makeSignal(
  overrides: Partial<DayScanSimulationSignal> = {},
): DayScanSimulationSignal {
  return {
    date: "2026-06-09",
    strategy: "deepak",
    side: "BUY",
    scenarioNumber: 1,
    scenarioKey: "buy-1",
    entryTimeIst: "09:30",
    entryPrice: 500,
    exitTimeIst: null,
    exitPrice: null,
    targetHit: false,
    profit: null,
    profitTarget: 10,
    bbMatchType: "crossed",
    symbol: "Reliance Industries",
    tradingSymbol: "RELIANCE",
    sector: "Energy",
    ...overrides,
  };
}

function makeExit(
  signal: DayScanSimulationSignal,
  overrides: Partial<DayScanSimulationExit> = {},
): DayScanSimulationExit {
  return {
    date: signal.date,
    strategy: signal.strategy,
    side: signal.side,
    scenarioNumber: signal.scenarioNumber,
    scenarioKey: signal.scenarioKey,
    tradingSymbol: signal.tradingSymbol,
    symbol: signal.symbol,
    sector: signal.sector,
    entryTimeIst: signal.entryTimeIst,
    entryPrice: signal.entryPrice,
    exitTimeIst: "10:00",
    exitPrice: 520,
    targetHit: true,
    profit: 20,
    profitTarget: signal.profitTarget,
    bbMatchType: signal.bbMatchType,
    exitReason: "target",
    stopLossHit: false,
    ...overrides,
  };
}

function makePayload(
  entries: DayScanSimulationSignal[],
  exits: DayScanSimulationExit[],
  sessionIndex = 0,
  simulatedTimeIst = "09:30",
): DayScanSimulationPayload {
  return {
    date: "2026-06-09",
    simulation: {
      sessionIndex,
      sessionCandleCount: 5,
      simulatedTimeIst,
    },
    entries,
    exits,
    errors: [],
    summary: {
      stocksScanned: 20,
      stocksWithSignals: entries.length,
      entryCount: entries.length,
      exitCount: exits.length,
      openPositions: entries.length - exits.length,
      buyCount: entries.filter((entry) => entry.side === "BUY").length,
      sellCount: entries.filter((entry) => entry.side === "SELL").length,
      targetsHit: exits.filter((exit) => exit.targetHit).length,
      avgProfit: null,
      errorCount: 0,
    },
  };
}

describe("dayOrderEngine", () => {
  it("builds stable signal keys", () => {
    const signal = makeSignal();
    expect(entrySignalKey(signal)).toBe("deepak-RELIANCE-09:30-1");
    expect(exitSignalKey(makeExit(signal))).toBe("deepak-RELIANCE-09:30-1");
  });

  it("opens a BUY entry only on the matching simulated candle", () => {
    const signal = makeSignal({ entryPrice: 500, entryTimeIst: "09:30" });
    const portfolio = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 0, "09:30"),
    );

    expect(portfolio.openPositions).toHaveLength(1);
    expect(portfolio.openPositions[0].quantity).toBe(ORDER_QUANTITY);
    expect(portfolio.cash).toBe(DAY_ORDER_INITIAL_CASH - 500 * ORDER_QUANTITY);
  });

  it("does not enter when the entry time has already passed", () => {
    const signal = makeSignal({ entryTimeIst: "10:15" });
    const portfolio = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 4, "13:00"),
    );

    expect(portfolio.openPositions).toHaveLength(0);
    expect(portfolio.skippedEntryKeys).toContain(entrySignalKey(signal));
  });

  it("opens multiple entries on the same candle when funds allow", () => {
    const first = makeSignal({
      tradingSymbol: "RELIANCE",
      entryPrice: 500,
      entryTimeIst: "10:15",
    });
    const second = makeSignal({
      tradingSymbol: "TCS",
      entryPrice: 600,
      entryTimeIst: "10:15",
      scenarioNumber: 2,
      scenarioKey: "buy-2",
    });

    const portfolio = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([first, second], [], 0, "10:15"),
    );

    expect(portfolio.openPositions).toHaveLength(2);
    expect(portfolio.cash).toBe(DAY_ORDER_INITIAL_CASH - (500 + 600) * ORDER_QUANTITY);
  });

  it("opens a later entry while another position is still open", () => {
    const first = makeSignal({
      tradingSymbol: "RELIANCE",
      entryPrice: 1500,
      entryTimeIst: "09:30",
    });
    const second = makeSignal({
      tradingSymbol: "TCS",
      entryPrice: 1500,
      entryTimeIst: "10:00",
    });

    const at0930 = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([first, second], [], 0, "09:30"),
    );
    expect(at0930.openPositions).toHaveLength(1);

    const at1000 = processDayOrderTick(
      at0930,
      makePayload([first, second], [], 1, "10:00"),
    );

    expect(at1000.openPositions).toHaveLength(2);
    expect(at1000.openPositions.map((position) => position.tradingSymbol)).toEqual([
      "RELIANCE",
      "TCS",
    ]);
  });

  it("enters a new signal on its entry candle after an earlier position exits", () => {
    const first = makeSignal({
      tradingSymbol: "RELIANCE",
      entryPrice: 1500,
      entryTimeIst: "09:30",
    });
    const second = makeSignal({
      tradingSymbol: "TCS",
      entryPrice: 1500,
      entryTimeIst: "10:15",
    });
    const firstExit = makeExit(first, { exitTimeIst: "10:00", exitPrice: 1510 });

    const at0930 = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([first, second], [], 0, "09:30"),
    );
    const at1000 = processDayOrderTick(
      at0930,
      makePayload([first, second], [firstExit], 1, "10:00"),
    );
    expect(at1000.openPositions).toHaveLength(0);

    const at1015 = processDayOrderTick(
      at1000,
      makePayload([first, second], [firstExit], 2, "10:15"),
    );

    expect(at1015.openPositions).toHaveLength(1);
    expect(at1015.openPositions[0].tradingSymbol).toBe("TCS");
  });

  it("fills a same-candle scan entry even when the ₹1 crore book is already deployed", () => {
    const settings = {
      quantity: 1000,
      minEntryPrice: 0,
      maxEntryPrice: 3000,
      stopLossPct: null,
      tradingSymbols: [],
    };
    const rows: Array<[string, "BUY" | "SELL", number]> = [
      ["COFORGE", "SELL", 2268.1],
      ["MPHASIS", "SELL", 2486.6],
      ["TCS", "SELL", 2602.7],
      ["LUPIN", "SELL", 2095],
      ["HINDUNILVR", "BUY", 2182.9],
      ["ADANIENT", "BUY", 2466.5],
      ["ASIANPAINT", "SELL", 2612],
    ];
    const entries = rows.map(([tradingSymbol, side, entryPrice]) =>
      makeSignal({
        strategy: "deeppro6",
        tradingSymbol,
        symbol: tradingSymbol,
        side,
        entryPrice,
        entryTimeIst: "09:25",
        scenarioKey: side === "BUY" ? "deeppro6 buy 5m" : "deeppro6 sell 5m",
      }),
    );

    const portfolio = applyDayOrderVisibleFrame(
      makePayload(entries, [], 2, "09:25"),
      settings,
    );

    expect(portfolio.fills.map((fill) => fill.tradingSymbol)).toEqual(
      rows.map(([tradingSymbol]) => tradingSymbol),
    );
    expect(portfolio.fills.find((fill) => fill.tradingSymbol === "ADANIENT")).toMatchObject({
      kind: "entry",
      side: "BUY",
      price: 2466.5,
      timeIst: "09:25",
      quantity: 1000,
    });
    expect(portfolio.fills.find((fill) => fill.tradingSymbol === "LUPIN")?.timeIst).toBe(
      "09:25",
    );
    expect(portfolio.cash).toBeLessThan(0);
    expect(portfolio.skippedEntryKeys).toEqual([]);
  });

  it("still fills a later entry when earlier trades have used the cash", () => {
    const first = makeSignal({
      tradingSymbol: "RELIANCE",
      entryPrice: 1900,
      entryTimeIst: "09:30",
    });
    const second = makeSignal({
      tradingSymbol: "TCS",
      entryPrice: 1900,
      entryTimeIst: "09:45",
    });
    const firstExit = makeExit(first, { exitTimeIst: "10:00", exitPrice: 1910 });

    const limitedCash = {
      ...createInitialDayOrderPortfolio(),
      cash: 200_000,
    };

    const at0945 = processDayOrderTick(
      processDayOrderTick(limitedCash, makePayload([first, second], [], 0, "09:30")),
      makePayload([first, second], [], 1, "09:45"),
    );
    expect(at0945.fills.some((fill) => fill.tradingSymbol === "TCS" && fill.timeIst === "09:45")).toBe(
      true,
    );

    const at1000 = processDayOrderTick(
      at0945,
      makePayload([first, second], [firstExit], 2, "10:00"),
    );
    expect(at1000.openPositions.map((position) => position.tradingSymbol)).toEqual(["TCS"]);
  });

  it("skips entries above max price and marks them missed", () => {
    const signal = makeSignal({ entryPrice: 1901, entryTimeIst: "09:30" });
    const portfolio = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 0, "09:30"),
    );

    expect(portfolio.openPositions).toHaveLength(0);
    expect(portfolio.skippedEntryKeys).toContain(entrySignalKey(signal));
  });

  it("honors a custom quantity for the date run", () => {
    const signal = makeSignal({ entryPrice: 500, entryTimeIst: "09:30" });
    const portfolio = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 0, "09:30"),
      { quantity: 25, minEntryPrice: 0, maxEntryPrice: 1900, stopLossPct: null, tradingSymbols: [] },
    );

    expect(portfolio.openPositions[0]?.quantity).toBe(25);
    expect(portfolio.cash).toBe(DAY_ORDER_INITIAL_CASH - 500 * 25);
  });

  it("skips entries below the configured min entry price", () => {
    const signal = makeSignal({ entryPrice: 400, entryTimeIst: "09:30" });
    const portfolio = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 0, "09:30"),
      { quantity: 100, minEntryPrice: 500, maxEntryPrice: 1900, stopLossPct: null, tradingSymbols: [] },
    );

    expect(portfolio.openPositions).toHaveLength(0);
    expect(portfolio.skippedEntryKeys).toContain(entrySignalKey(signal));
  });

  it("allows entries up to a raised max entry price", () => {
    const signal = makeSignal({ entryPrice: 2500, entryTimeIst: "09:30" });
    const portfolio = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 0, "09:30"),
      { quantity: 10, minEntryPrice: 0, maxEntryPrice: 3000, stopLossPct: null, tradingSymbols: [] },
    );

    expect(portfolio.openPositions).toHaveLength(1);
    expect(portfolio.openPositions[0]?.quantity).toBe(10);
  });

  it("validates run settings", () => {
    expect(
      validateDayOrderRunSettings({
        quantity: 100,
        minEntryPrice: 0,
        maxEntryPrice: 1900,
        stopLossPct: null,
      tradingSymbols: [],
      }),
    ).toBeNull();
    expect(
      validateDayOrderRunSettings({
        quantity: 0,
        minEntryPrice: 0,
        maxEntryPrice: 1900,
        stopLossPct: null,
      tradingSymbols: [],
      }),
    ).toMatch(/Quantity/);
    expect(
      validateDayOrderRunSettings({
        quantity: 100,
        minEntryPrice: 2000,
        maxEntryPrice: 1900,
        stopLossPct: null,
      tradingSymbols: [],
      }),
    ).toMatch(/Min entry price cannot be greater/);
  });

  it("squares off at scan exit and realizes P&L", () => {
    const signal = makeSignal({ entryPrice: 500, entryTimeIst: "09:30" });
    const exit = makeExit(signal, { exitPrice: 520, exitTimeIst: "10:00" });
    const opened = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 0, "09:30"),
    );
    const closed = processDayOrderTick(
      opened,
      makePayload([signal], [exit], 1, "10:00"),
    );

    expect(closed.openPositions).toHaveLength(0);
    expect(closed.realizedPnL).toBe(
      netRealizedPnLAfterBrokerageCharges("BUY", 500, 520, ORDER_QUANTITY),
    );
    expect(closed.realizedPnL).toBeLessThan(2000);
    const exitFill = closed.fills.find((fill) => fill.kind === "exit");
    expect(exitFill?.brokerageCharges).toBeGreaterThan(0);
    expect(exitFill?.grossPnL).toBe(2000);
    expect(exitFill?.realizedPnL).toBe(
      (exitFill?.grossPnL ?? 0) - (exitFill?.brokerageCharges ?? 0),
    );
  });

  it("does not duplicate entries on repeated ticks", () => {
    const signal = makeSignal({ entryTimeIst: "09:30" });
    const payload = makePayload([signal], [], 0, "09:30");
    const first = processDayOrderTick(createInitialDayOrderPortfolio(), payload);
    const second = processDayOrderTick(first, payload);

    expect(second.openPositions).toHaveLength(1);
    expect(second.fills.filter((fill) => fill.kind === "entry")).toHaveLength(1);
  });

  it("marks open entry unrealized PnL from simulation mid prices", () => {
    const signal = makeSignal({
      entryPrice: 500,
      entryTimeIst: "09:30",
      tradingSymbol: "RELIANCE",
    });
    const portfolio = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 0, "09:30"),
    );
    const marks = marksMapFromSimulation([
      { tradingSymbol: "RELIANCE", price: 510 },
    ]);
    const pnl = computeDayOrderPnL(portfolio, marks);
    const entryFill = portfolio.fills.find((fill) => fill.kind === "entry")!;
    const openKeys = new Set(portfolio.openPositions.map((p) => p.signalKey));

    expect(pnl.unrealizedPnL).toBe(10 * ORDER_QUANTITY);
    expect(dayOrderFillDisplayPnL(entryFill, openKeys, marks)).toBe(
      10 * ORDER_QUANTITY,
    );
    expect(dayOrderFillDisplayPnL(entryFill, openKeys, null)).toBeNull();
  });

  it("only enters allowlisted stocks when tradingSymbols is set", () => {
    const tcs = makeSignal({
      entryPrice: 1000,
      entryTimeIst: "09:30",
      tradingSymbol: "TCS",
    });
    const reliance = makeSignal({
      entryPrice: 1200,
      entryTimeIst: "09:30",
      tradingSymbol: "RELIANCE",
      scenarioNumber: 2,
      scenarioKey: "buy-2",
    });
    const portfolio = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([tcs, reliance], [], 0, "09:30"),
      {
        quantity: ORDER_QUANTITY,
        minEntryPrice: 0,
        maxEntryPrice: 5000,
        stopLossPct: null,
        tradingSymbols: ["RELIANCE"],
      },
    );

    expect(portfolio.openPositions).toHaveLength(1);
    expect(portfolio.openPositions[0].tradingSymbol).toBe("RELIANCE");
  });

  it("enters any stock when tradingSymbols allowlist is empty", () => {
    const tcs = makeSignal({
      entryPrice: 1000,
      entryTimeIst: "09:30",
      tradingSymbol: "TCS",
    });
    const reliance = makeSignal({
      entryPrice: 1200,
      entryTimeIst: "09:30",
      tradingSymbol: "RELIANCE",
      scenarioNumber: 2,
      scenarioKey: "buy-2",
    });
    const portfolio = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([tcs, reliance], [], 0, "09:30"),
      {
        quantity: ORDER_QUANTITY,
        minEntryPrice: 0,
        maxEntryPrice: 5000,
        stopLossPct: null,
        tradingSymbols: [],
      },
    );

    expect(portfolio.openPositions).toHaveLength(2);
  });

  it("exits without reverse when stop-loss % is hit against the mark", () => {
    const signal = makeSignal({
      entryPrice: 1000,
      entryTimeIst: "09:30",
      tradingSymbol: "TCS",
      side: "BUY",
    });
    const opened = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 0, "09:30"),
    );

    const afterStop = processDayOrderTick(
      opened,
      {
        ...makePayload([signal], [], 1, "09:45"),
        marks: [{ tradingSymbol: "TCS", price: 990, timeIst: "09:45" }],
      },
      {
        quantity: ORDER_QUANTITY,
        minEntryPrice: 0,
        maxEntryPrice: 5000,
        stopLossPct: 1,
      tradingSymbols: [],
      },
    );

    expect(afterStop.openPositions).toHaveLength(0);
    expect(afterStop.fills.filter((fill) => fill.kind === "exit")).toHaveLength(1);
    expect(afterStop.fills.filter((fill) => fill.kind === "entry")).toHaveLength(1);
    expect(afterStop.fills.at(-1)?.kind).toBe("exit");
    expect(afterStop.fills.at(-1)?.price).toBe(990);
    expect(afterStop.fills.at(-1)?.exitReason).toBe("stop_loss");
    expect(afterStop.realizedPnL).toBe(
      netRealizedPnLAfterBrokerageCharges("BUY", 1000, 990, ORDER_QUANTITY),
    );
    expect(afterStop.realizedPnL).toBeLessThan(-10 * ORDER_QUANTITY);
  });

  it("does not apply stop-loss when pct is blank/zero", () => {
    const signal = makeSignal({
      entryPrice: 1000,
      entryTimeIst: "09:30",
      tradingSymbol: "TCS",
    });
    const opened = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 0, "09:30"),
    );
    const after = processDayOrderTick(
      opened,
      {
        ...makePayload([signal], [], 1, "09:45"),
        marks: [{ tradingSymbol: "TCS", price: 900, timeIst: "09:45" }],
      },
      {
        quantity: ORDER_QUANTITY,
        minEntryPrice: 0,
        maxEntryPrice: 5000,
        stopLossPct: null,
      tradingSymbols: [],
      },
    );

    expect(after.openPositions).toHaveLength(1);
    expect(after.openPositions[0].side).toBe("BUY");
    expect(after.fills.filter((fill) => fill.kind === "exit")).toHaveLength(0);
  });

  it("voluntarily closes an open position at mark without reverse", () => {
    const signal = makeSignal({
      entryPrice: 1000,
      entryTimeIst: "09:30",
      tradingSymbol: "TCS",
      side: "BUY",
    });
    const opened = processDayOrderTick(
      createInitialDayOrderPortfolio(),
      makePayload([signal], [], 0, "09:30"),
    );
    const signalKey = opened.openPositions[0].signalKey;
    const closed = closeDayOrderPositionAtMark(
      opened,
      signalKey,
      1030,
      "10:15",
      2,
    );

    expect(closed.openPositions).toHaveLength(0);
    expect(closed.fills.filter((fill) => fill.kind === "exit")).toHaveLength(1);
    expect(closed.fills.at(-1)?.price).toBe(1030);
    expect(closed.fills.at(-1)?.realizedPnL).toBe(
      netRealizedPnLAfterBrokerageCharges("BUY", 1000, 1030, ORDER_QUANTITY),
    );
    expect(closed.fills.at(-1)?.exitReason).toBe("manual");
    expect(closed.realizedPnL).toBe(
      netRealizedPnLAfterBrokerageCharges("BUY", 1000, 1030, ORDER_QUANTITY),
    );
    expect(closed.openPositions.every((p) => !p.signalKey.includes("-sl-rev"))).toBe(
      true,
    );
  });

  it("mirrors the visible scan entries and exits, including an earlier candle", () => {
    const early = makeSignal({
      tradingSymbol: "ICICIBANK",
      entryTimeIst: "09:15",
      entryPrice: 1638.8,
    });
    const later = makeSignal({
      tradingSymbol: "MPHASIS",
      entryTimeIst: "09:15",
      entryPrice: 2395.95,
      scenarioNumber: 2,
    });
    const tooDear = makeSignal({
      tradingSymbol: "TCS",
      entryTimeIst: "09:15",
      entryPrice: 4200,
      scenarioNumber: 3,
    });
    const exit = makeExit(early, {
      exitTimeIst: "09:30",
      exitPrice: 1600,
      targetHit: false,
      stopLossHit: true,
      exitReason: "stop_loss",
    });

    const portfolio = applyDayOrderVisibleFrame(
      makePayload([early, later, tooDear], [exit], 1, "09:30"),
      {
        quantity: 100,
        minEntryPrice: 1000,
        maxEntryPrice: 3900,
        stopLossPct: 0.6,
        tradingSymbols: [],
      },
    );

    const symbols = portfolio.fills
      .filter((fill) => fill.kind === "entry")
      .map((fill) => fill.tradingSymbol)
      .sort();
    expect(symbols).toEqual(["ICICIBANK", "MPHASIS"]);
    expect(portfolio.openPositions.map((row) => row.tradingSymbol)).toEqual(["MPHASIS"]);
    const closed = portfolio.fills.find(
      (fill) => fill.kind === "exit" && fill.tradingSymbol === "ICICIBANK",
    );
    expect(closed?.exitReason).toBe("stop_loss");
    expect(closed?.price).toBe(1600);
  });
});
