import type {
  DayScanSimulationExit,
  DayScanSimulationPayload,
  DayScanSimulationSignal,
} from "../types/backtest";
import type {
  DayOrderFill,
  DayOrderOpenPosition,
  DayOrderPnLSummary,
  DayOrderPortfolio,
  DayOrderRunSettings,
} from "../types/dayOrder";
import {
  DAY_ORDER_INITIAL_CASH,
  DEFAULT_DAY_ORDER_RUN_SETTINGS,
} from "../types/dayOrder";
import { brokerageCharges } from "./brokerageCharges";
import {
  isStopLossHit,
  normalizeStopLossPct,
  oppositeSide,
} from "./stopLossPct";

let fillIdCounter = 0;

function createFillId(): string {
  fillIdCounter += 1;
  return `day-order-fill-${fillIdCounter}-${Date.now()}`;
}

export function entrySignalKey(signal: DayScanSimulationSignal): string {
  return `${signal.strategy}-${signal.tradingSymbol}-${signal.entryTimeIst}-${signal.scenarioNumber}`;
}

export function exitSignalKey(exit: DayScanSimulationExit): string {
  return `${exit.strategy}-${exit.tradingSymbol}-${exit.entryTimeIst}-${exit.scenarioNumber}`;
}

export function createInitialDayOrderPortfolio(): DayOrderPortfolio {
  return {
    cash: DAY_ORDER_INITIAL_CASH,
    openPositions: [],
    fills: [],
    realizedPnL: 0,
    skippedEntryKeys: [],
  };
}

function compareTimeIst(a: string, b: string): number {
  return a.localeCompare(b);
}

function requiredCapital(entryPrice: number, quantity: number): number {
  return entryPrice * quantity;
}

function deployedCapital(positions: DayOrderOpenPosition[]): number {
  return positions.reduce(
    (total, position) => total + position.entryPrice * position.quantity,
    0,
  );
}

export function computeDayOrderPositionPnL(
  side: DayOrderOpenPosition["side"],
  entryPrice: number,
  markPrice: number,
  quantity: number,
): number {
  if (side === "BUY") {
    return (markPrice - entryPrice) * quantity;
  }
  return (entryPrice - markPrice) * quantity;
}

export function computeDayOrderPnL(
  portfolio: DayOrderPortfolio,
  marks?: ReadonlyMap<string, number> | Record<string, number> | null,
): DayOrderPnLSummary {
  const deployed = deployedCapital(portfolio.openPositions);
  let unrealizedPnL = 0;

  for (const position of portfolio.openPositions) {
    const mark =
      marks == null
        ? undefined
        : marks instanceof Map
          ? marks.get(position.tradingSymbol)
          : marks[position.tradingSymbol];
    if (typeof mark === "number" && Number.isFinite(mark)) {
      unrealizedPnL += computeDayOrderPositionPnL(
        position.side,
        position.entryPrice,
        mark,
        position.quantity,
      );
    }
  }

  const equity = portfolio.cash + deployed + unrealizedPnL;
  const realizedPnL = portfolio.realizedPnL;
  const totalPnL = realizedPnL + unrealizedPnL;

  return {
    cash: portfolio.cash,
    deployedCapital: deployed,
    equity,
    unrealizedPnL,
    realizedPnL,
    totalPnL,
    returnPct:
      DAY_ORDER_INITIAL_CASH > 0 ? (totalPnL / DAY_ORDER_INITIAL_CASH) * 100 : 0,
  };
}

export function marksMapFromSimulation(
  marks: Array<{ tradingSymbol: string; price: number }> | undefined | null,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const mark of marks ?? []) {
    if (Number.isFinite(mark.price)) {
      map.set(mark.tradingSymbol, mark.price);
    }
  }
  return map;
}

/** Display P&L for an order-history row (exit realized, or open-entry unrealized). */
export function dayOrderFillDisplayPnL(
  fill: DayOrderFill,
  openSignalKeys: ReadonlySet<string>,
  marks?: ReadonlyMap<string, number> | null,
): number | null {
  if (fill.kind === "exit") {
    return fill.realizedPnL;
  }
  if (!openSignalKeys.has(fill.signalKey)) {
    return null;
  }
  const mark = marks?.get(fill.tradingSymbol);
  if (typeof mark !== "number" || !Number.isFinite(mark)) {
    return null;
  }
  return computeDayOrderPositionPnL(fill.side, fill.price, mark, fill.quantity);
}

function createEntryFill(
  signal: DayScanSimulationSignal,
  signalKey: string,
  sessionIndex: number,
  quantity: number,
): DayOrderFill {
  return {
    id: createFillId(),
    kind: "entry",
    signalKey,
    tradingSymbol: signal.tradingSymbol,
    symbol: signal.symbol,
    strategy: signal.strategy,
    side: signal.side,
    quantity,
    price: signal.entryPrice,
    timeIst: signal.entryTimeIst,
    sessionIndex,
    realizedPnL: null,
  };
}

function createExitFill(
  exit: DayScanSimulationExit,
  position: DayOrderOpenPosition,
  sessionIndex: number,
  exitEconomics: { realizedPnL: number; grossPnL: number; brokerageCharges: number },
): DayOrderFill {
  const exitSide: DayOrderFill["side"] = position.side === "BUY" ? "SELL" : "BUY";

  return {
    id: createFillId(),
    kind: "exit",
    signalKey: position.signalKey,
    tradingSymbol: exit.tradingSymbol,
    symbol: exit.symbol,
    strategy: exit.strategy,
    side: exitSide,
    quantity: position.quantity,
    price: exit.exitPrice,
    timeIst: exit.exitTimeIst,
    sessionIndex,
    realizedPnL: exitEconomics.realizedPnL,
    grossPnL: exitEconomics.grossPnL,
    brokerageCharges: exitEconomics.brokerageCharges,
    exitReason: exit.exitReason,
    targetHit: exit.targetHit,
    stopLossHit: exit.stopLossHit,
  };
}

/**
 * Round-trip economics for an individual Day Order (Trade Simulator) stock exit:
 * gross P&L, brokerage-charges, and net realized P&L.
 */
function computeExitEconomics(
  position: DayOrderOpenPosition,
  exitPrice: number,
): { realizedPnL: number; grossPnL: number; brokerageCharges: number } {
  const buyPrice = position.side === "BUY" ? position.entryPrice : exitPrice;
  const sellPrice = position.side === "BUY" ? exitPrice : position.entryPrice;
  const breakdown = brokerageCharges({
    buyPrice,
    sellPrice,
    quantity: position.quantity,
  });
  return {
    realizedPnL: breakdown.netProfit,
    grossPnL: breakdown.grossProfit,
    brokerageCharges: breakdown.totalCharges,
  };
}

/**
 * Voluntarily close one open position at a mark/mid price (no reverse entry).
 * Returns the unchanged portfolio when the position or mark is missing.
 */
export function closeDayOrderPositionAtMark(
  portfolio: DayOrderPortfolio,
  signalKey: string,
  markPrice: number,
  timeIst: string,
  sessionIndex: number,
): DayOrderPortfolio {
  if (!Number.isFinite(markPrice)) {
    return portfolio;
  }

  const position = portfolio.openPositions.find(
    (row) => row.signalKey === signalKey,
  );
  if (!position) {
    return portfolio;
  }

  const exitEconomics = computeExitEconomics(position, markPrice);
  const pnl = exitEconomics.realizedPnL;
  const marginReleased = requiredCapital(position.entryPrice, position.quantity);
  // Release locked capital and credit net P&L (after brokerage-charges).
  const exitProceeds = marginReleased + pnl;
  const exitSide = oppositeSide(position.side);

  const exitFill: DayOrderFill = {
    id: createFillId(),
    kind: "exit",
    signalKey: position.signalKey,
    tradingSymbol: position.tradingSymbol,
    symbol: position.symbol,
    strategy: position.strategy,
    side: exitSide,
    quantity: position.quantity,
    price: markPrice,
    timeIst,
    sessionIndex,
    realizedPnL: pnl,
    grossPnL: exitEconomics.grossPnL,
    brokerageCharges: exitEconomics.brokerageCharges,
    exitReason: "manual",
  };

  return {
    cash: portfolio.cash + exitProceeds,
    openPositions: portfolio.openPositions.filter(
      (row) => row.signalKey !== signalKey,
    ),
    fills: [...portfolio.fills, exitFill],
    realizedPnL: portfolio.realizedPnL + pnl,
    skippedEntryKeys: portfolio.skippedEntryKeys,
  };
}

function processExits(
  portfolio: DayOrderPortfolio,
  exits: DayScanSimulationExit[],
  sessionIndex: number,
): DayOrderPortfolio {
  let next = portfolio;

  const sortedExits = [...exits].sort((a, b) =>
    compareTimeIst(a.exitTimeIst, b.exitTimeIst),
  );

  for (const exit of sortedExits) {
    const signalKey = exitSignalKey(exit);
    const positionIndex = next.openPositions.findIndex(
      (position) => position.signalKey === signalKey,
    );

    if (positionIndex < 0) {
      continue;
    }

    const position = next.openPositions[positionIndex];
    const exitEconomics = computeExitEconomics(position, exit.exitPrice);
    const pnl = exitEconomics.realizedPnL;
    const marginReleased = requiredCapital(position.entryPrice, position.quantity);
    const exitProceeds = marginReleased + pnl;

    const fill = createExitFill(exit, position, sessionIndex, exitEconomics);
    const openPositions = next.openPositions.filter((_, index) => index !== positionIndex);

    next = {
      cash: next.cash + exitProceeds,
      openPositions,
      fills: [...next.fills, fill],
      realizedPnL: next.realizedPnL + pnl,
      skippedEntryKeys: next.skippedEntryKeys,
    };
  }

  return next;
}

function canOpenEntry(
  portfolio: DayOrderPortfolio,
  entryPrice: number,
  quantity: number,
): boolean {
  return portfolio.cash >= requiredCapital(entryPrice, quantity);
}

function isEntryPriceInRange(
  entryPrice: number,
  settings: DayOrderRunSettings,
): boolean {
  return (
    entryPrice >= settings.minEntryPrice && entryPrice <= settings.maxEntryPrice
  );
}

/** Empty allowlist means all symbols are eligible. */
export function isTradingSymbolAllowed(
  tradingSymbol: string,
  settings: Pick<DayOrderRunSettings, "tradingSymbols">,
): boolean {
  const allowlist = settings.tradingSymbols ?? [];
  if (allowlist.length === 0) {
    return true;
  }
  const normalized = tradingSymbol.trim().toUpperCase();
  return allowlist.some((symbol) => symbol === normalized);
}

function processEntries(
  portfolio: DayOrderPortfolio,
  entries: DayScanSimulationSignal[],
  sessionIndex: number,
  simulatedTimeIst: string,
  settings: DayOrderRunSettings,
): DayOrderPortfolio {
  let next: DayOrderPortfolio = {
    ...portfolio,
    skippedEntryKeys: [...portfolio.skippedEntryKeys],
  };
  const skippedKeys = new Set(next.skippedEntryKeys);
  const openKeys = new Set(next.openPositions.map((position) => position.signalKey));
  const closedKeys = new Set(
    next.fills.filter((fill) => fill.kind === "exit").map((fill) => fill.signalKey),
  );

  for (const signal of entries) {
    if (!isTradingSymbolAllowed(signal.tradingSymbol, settings)) {
      continue;
    }
    const signalKey = entrySignalKey(signal);
    if (
      signal.entryTimeIst < simulatedTimeIst &&
      !openKeys.has(signalKey) &&
      !closedKeys.has(signalKey)
    ) {
      skippedKeys.add(signalKey);
    }
  }

  const sortedEntries = [...entries].sort((a, b) =>
    compareTimeIst(a.entryTimeIst, b.entryTimeIst),
  );

  for (const signal of sortedEntries) {
    if (!isTradingSymbolAllowed(signal.tradingSymbol, settings)) {
      continue;
    }

    const signalKey = entrySignalKey(signal);

    if (openKeys.has(signalKey) || closedKeys.has(signalKey) || skippedKeys.has(signalKey)) {
      continue;
    }

    if (signal.entryTimeIst !== simulatedTimeIst) {
      continue;
    }

    if (!isEntryPriceInRange(signal.entryPrice, settings)) {
      skippedKeys.add(signalKey);
      continue;
    }

    if (!canOpenEntry(next, signal.entryPrice, settings.quantity)) {
      skippedKeys.add(signalKey);
      continue;
    }

    const margin = requiredCapital(signal.entryPrice, settings.quantity);
    const position: DayOrderOpenPosition = {
      signalKey,
      tradingSymbol: signal.tradingSymbol,
      symbol: signal.symbol,
      strategy: signal.strategy,
      side: signal.side,
      quantity: settings.quantity,
      entryPrice: signal.entryPrice,
      entryTimeIst: signal.entryTimeIst,
    };

    next = {
      cash: next.cash - margin,
      openPositions: [...next.openPositions, position],
      fills: [
        ...next.fills,
        createEntryFill(signal, signalKey, sessionIndex, settings.quantity),
      ],
      realizedPnL: next.realizedPnL,
      skippedEntryKeys: [...skippedKeys],
    };
    openKeys.add(signalKey);
  }

  next.skippedEntryKeys = [...skippedKeys];
  return next;
}

/**
 * Exit open positions that hit the configured adverse loss % at the mark.
 * No reverse entry — flat until the next strategy signal.
 */
function processStopLossExits(
  portfolio: DayOrderPortfolio,
  marks: ReadonlyMap<string, number>,
  sessionIndex: number,
  simulatedTimeIst: string,
  settings: DayOrderRunSettings,
): DayOrderPortfolio {
  const stopLossPct = normalizeStopLossPct(settings.stopLossPct);
  if (stopLossPct == null) {
    return portfolio;
  }

  let next = portfolio;
  const openSnapshot = [...next.openPositions];

  for (const position of openSnapshot) {
    const stillOpen = next.openPositions.some(
      (row) => row.signalKey === position.signalKey,
    );
    if (!stillOpen) {
      continue;
    }

    const mark = marks.get(position.tradingSymbol);
    if (typeof mark !== "number" || !Number.isFinite(mark)) {
      continue;
    }

    if (
      !isStopLossHit(position.side, position.entryPrice, mark, stopLossPct)
    ) {
      continue;
    }

    const exitEconomics = computeExitEconomics(position, mark);
    const pnl = exitEconomics.realizedPnL;
    const marginReleased = requiredCapital(position.entryPrice, position.quantity);
    const exitProceeds = marginReleased + pnl;
    const exitSide = oppositeSide(position.side);

    const exitFill: DayOrderFill = {
      id: createFillId(),
      kind: "exit",
      signalKey: position.signalKey,
      tradingSymbol: position.tradingSymbol,
      symbol: position.symbol,
      strategy: position.strategy,
      side: exitSide,
      quantity: position.quantity,
      price: mark,
      timeIst: simulatedTimeIst,
      sessionIndex,
      realizedPnL: pnl,
      grossPnL: exitEconomics.grossPnL,
      brokerageCharges: exitEconomics.brokerageCharges,
      exitReason: "stop_loss",
    };

    next = {
      cash: next.cash + exitProceeds,
      openPositions: next.openPositions.filter(
        (row) => row.signalKey !== position.signalKey,
      ),
      fills: [...next.fills, exitFill],
      realizedPnL: next.realizedPnL + pnl,
      skippedEntryKeys: next.skippedEntryKeys,
    };
  }

  return next;
}

/**
 * Paper book for the signals visible on the current Day Scan Simulator frame.
 * Opens every in-range entry at or before the simulated time, then applies the
 * frame's exits (targets, flips, and the stop-loss overlay). Cash from an
 * earlier exit is released before a later entry. No second stop-loss pass —
 * the frame already contains the stop-loss exit the scan table shows.
 */
export function applyDayOrderVisibleFrame(
  payload: DayScanSimulationPayload,
  settings: DayOrderRunSettings = DEFAULT_DAY_ORDER_RUN_SETTINGS,
): DayOrderPortfolio {
  const simulatedTimeIst = payload.simulation.simulatedTimeIst;
  const sessionIndex = payload.simulation.sessionIndex;
  const times = new Set<string>();

  for (const entry of payload.entries) {
    if (compareTimeIst(entry.entryTimeIst, simulatedTimeIst) <= 0) {
      times.add(entry.entryTimeIst);
    }
  }
  for (const exit of payload.exits) {
    if (compareTimeIst(exit.exitTimeIst, simulatedTimeIst) <= 0) {
      times.add(exit.exitTimeIst);
    }
  }

  const ordered = [...times].sort(compareTimeIst);
  let portfolio = createInitialDayOrderPortfolio();

  for (const time of ordered) {
    const exitsNow = payload.exits.filter((exit) => exit.exitTimeIst === time);
    const priorExits = exitsNow.filter((exit) => exit.entryTimeIst !== time);
    const sameBarExits = exitsNow.filter((exit) => exit.entryTimeIst === time);
    const entriesNow = payload.entries.filter((entry) => entry.entryTimeIst === time);

    portfolio = processExits(portfolio, priorExits, sessionIndex);
    portfolio = processEntries(
      portfolio,
      entriesNow,
      sessionIndex,
      time,
      settings,
    );
    portfolio = processExits(portfolio, sameBarExits, sessionIndex);
  }

  return portfolio;
}

export function processDayOrderTick(
  portfolio: DayOrderPortfolio,
  payload: DayScanSimulationPayload,
  settings: DayOrderRunSettings = DEFAULT_DAY_ORDER_RUN_SETTINGS,
): DayOrderPortfolio {
  const sessionIndex = payload.simulation.sessionIndex;
  const simulatedTimeIst = payload.simulation.simulatedTimeIst;
  const afterExits = processExits(portfolio, payload.exits, sessionIndex);
  const afterStopLoss = processStopLossExits(
    afterExits,
    marksMapFromSimulation(payload.marks),
    sessionIndex,
    simulatedTimeIst,
    settings,
  );
  return processEntries(
    afterStopLoss,
    payload.entries,
    sessionIndex,
    simulatedTimeIst,
    settings,
  );
}

/** Validate UI-editable run settings; returns an error message or null. */
export function validateDayOrderRunSettings(settings: DayOrderRunSettings): string | null {
  if (!Number.isInteger(settings.quantity) || settings.quantity < 1) {
    return "Quantity must be a positive integer.";
  }
  if (!Number.isFinite(settings.minEntryPrice) || settings.minEntryPrice < 0) {
    return "Min entry price must be a number ≥ 0.";
  }
  if (!Number.isFinite(settings.maxEntryPrice) || settings.maxEntryPrice < 0) {
    return "Max entry price must be a number ≥ 0.";
  }
  if (settings.minEntryPrice > settings.maxEntryPrice) {
    return "Min entry price cannot be greater than max entry price.";
  }
  if (
    settings.stopLossPct != null &&
    (!Number.isFinite(settings.stopLossPct) || settings.stopLossPct < 0)
  ) {
    return "Stop-loss % must be blank, 0 (off), or a positive number.";
  }
  return null;
}
