import { describe, expect, it } from "vitest";

import type { DayScanSimulationPayload } from "../types/backtest";
import { simulationPayloadToSamcoTrades } from "./simulationSamcoTrades";

describe("simulationPayloadToSamcoTrades", () => {
  it("copies visible entries and attaches the matching exit", () => {
    const payload: DayScanSimulationPayload = {
      date: "2026-12-04",
      simulation: {
        sessionIndex: 1,
        sessionCandleCount: 24,
        simulatedTimeIst: "09:30",
      },
      entries: [
        {
          date: "2026-12-04",
          strategy: "deeppro1",
          side: "BUY",
          scenarioNumber: 1,
          scenarioKey: "buy",
          entryTimeIst: "09:15",
          entryPrice: 1638.8,
          exitTimeIst: null,
          exitPrice: null,
          targetHit: false,
          profit: null,
          profitTarget: 0.6,
          bbMatchType: "close",
          symbol: "ICICI Bank",
          tradingSymbol: "ICICIBANK",
          sector: "Bank",
        },
        {
          date: "2026-12-04",
          strategy: "deeppro1",
          side: "SELL",
          scenarioNumber: 1,
          scenarioKey: "sell",
          entryTimeIst: "09:15",
          entryPrice: 1112.35,
          exitTimeIst: null,
          exitPrice: null,
          targetHit: false,
          profit: null,
          profitTarget: 0.6,
          bbMatchType: "close",
          symbol: "Jindal Steel",
          tradingSymbol: "JINDALSTEL",
          sector: "Metal",
        },
      ],
      exits: [
        {
          date: "2026-12-04",
          strategy: "deeppro1",
          side: "BUY",
          scenarioNumber: 1,
          scenarioKey: "buy",
          tradingSymbol: "ICICIBANK",
          symbol: "ICICI Bank",
          sector: "Bank",
          entryTimeIst: "09:15",
          entryPrice: 1638.8,
          exitTimeIst: "09:30",
          exitPrice: 1600,
          targetHit: false,
          profit: -38.8,
          profitTarget: 0.6,
          bbMatchType: "close",
          exitReason: "stop_loss",
          stopLossHit: true,
        },
      ],
      marks: [
        { tradingSymbol: "ICICIBANK", price: 1600, timeIst: "09:30" },
        { tradingSymbol: "JINDALSTEL", price: 1100, timeIst: "09:30" },
      ],
      errors: [],
      summary: {
        stocksScanned: 50,
        stocksWithSignals: 2,
        entryCount: 2,
        exitCount: 1,
        openPositions: 1,
        buyCount: 1,
        sellCount: 1,
        targetsHit: 0,
        stopsHit: 1,
        avgProfit: null,
        errorCount: 0,
      },
    };

    const trades = simulationPayloadToSamcoTrades(payload);
    expect(trades).toHaveLength(2);
    expect(trades[0]).toMatchObject({
      tradingSymbol: "ICICIBANK",
      side: "BUY",
      entryTimeIst: "09:15",
      entryPrice: 1638.8,
      exitTimeIst: "09:30",
      exitPrice: 1600,
      stopLossHit: true,
      exitReason: "stop_loss",
    });
    expect(trades[1]).toMatchObject({
      tradingSymbol: "JINDALSTEL",
      side: "SELL",
      entryTimeIst: "09:15",
      entryPrice: 1112.35,
      exitTimeIst: null,
      exitPrice: null,
      stopLossHit: false,
      markPrice: 1100,
    });
  });
});
