import type {
  DayScanSimulationExit,
  DayScanSimulationPayload,
  DayScanSimulationSignal,
} from "../types/backtest";

export interface SimulationSamcoTrade {
  tradingSymbol: string;
  symbol: string;
  sector: string;
  side: "BUY" | "SELL";
  scenarioNumber: number;
  scenarioKey: string;
  entryTimeIst: string;
  entryPrice: number;
  exitTimeIst: string | null;
  exitPrice: number | null;
  targetHit: boolean;
  exitReason: string | null;
  stopLossHit: boolean;
  markPrice: number | null;
}

function tradeKey(trade: {
  strategy: string;
  tradingSymbol: string;
  entryTimeIst: string;
  scenarioNumber: number;
}): string {
  return `${trade.strategy}-${trade.tradingSymbol}-${trade.entryTimeIst}-${trade.scenarioNumber}`;
}

/**
 * Join the simulator's visible entries and exits into the trade rows Samco ingests.
 * One row per entry. Exit time, price, and stop-loss come from the exit table
 * when that entry has closed by the simulated time.
 */
export function simulationPayloadToSamcoTrades(
  payload: DayScanSimulationPayload,
): SimulationSamcoTrade[] {
  const exits = new Map<string, DayScanSimulationExit>();
  for (const exit of payload.exits) {
    exits.set(tradeKey(exit), exit);
  }

  const markBySymbol = new Map(
    (payload.marks ?? []).map((mark) => [mark.tradingSymbol, mark.price]),
  );

  return payload.entries.map((entry) => toTrade(entry, exits.get(tradeKey(entry)), markBySymbol));
}

function toTrade(
  entry: DayScanSimulationSignal,
  exit: DayScanSimulationExit | undefined,
  markBySymbol: Map<string, number>,
): SimulationSamcoTrade {
  const mark = markBySymbol.get(entry.tradingSymbol);
  return {
    tradingSymbol: entry.tradingSymbol,
    symbol: entry.symbol,
    sector: entry.sector,
    side: entry.side,
    scenarioNumber: entry.scenarioNumber,
    scenarioKey: entry.scenarioKey,
    entryTimeIst: entry.entryTimeIst,
    entryPrice: entry.entryPrice,
    exitTimeIst: exit?.exitTimeIst ?? entry.exitTimeIst ?? null,
    exitPrice: exit?.exitPrice ?? entry.exitPrice ?? null,
    targetHit: exit?.targetHit ?? entry.targetHit,
    exitReason: exit?.exitReason ?? entry.exitReason ?? null,
    stopLossHit: exit?.stopLossHit === true || entry.stopLossHit === true,
    markPrice:
      typeof mark === "number" && Number.isFinite(mark)
        ? mark
        : typeof entry.markPrice === "number" && Number.isFinite(entry.markPrice)
          ? entry.markPrice
          : null,
  };
}
