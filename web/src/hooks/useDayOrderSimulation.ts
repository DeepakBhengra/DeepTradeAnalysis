import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useDayScanSimulationContext } from "../context/DayScanSimulationContext";
import type { DayOrderRunSettings, DayOrderSimStatus } from "../types/dayOrder";
import {
  applyDayOrderVisibleFrame,
  closeDayOrderPositionAtMark,
  computeDayOrderPnL,
  createInitialDayOrderPortfolio,
  marksMapFromSimulation,
  validateDayOrderRunSettings,
} from "../utils/dayOrderEngine";
import type { DayScanSimulationMark } from "../types/backtest";
import type { DayOrderPortfolio } from "../types/dayOrder";

interface UseDayOrderSimulationResult {
  orderDate: string;
  setOrderDate: (date: string) => void;
  status: DayOrderSimStatus;
  portfolio: DayOrderPortfolio;
  pnl: ReturnType<typeof computeDayOrderPnL>;
  marks: DayScanSimulationMark[];
  canStart: boolean;
  startBlockedReason: string | null;
  dateMismatch: boolean;
  catchingUp: boolean;
  runSettings: DayOrderRunSettings;
  setRunSettings: (settings: DayOrderRunSettings) => void;
  settingsError: string | null;
  setTradingSymbols: (symbols: string[]) => void;
  start: () => void;
  stop: () => void;
  /** Voluntarily exit an open position at the current mark mid. */
  closePosition: (signalKey: string) => boolean;
}

function getStartBlockedReason(
  scanStatus: string,
  hasFrame: boolean,
  dateMismatch: boolean,
  settingsError: string | null,
): string | null {
  if (dateMismatch) {
    return "Order date must match Day Scan Simulator date.";
  }
  if (settingsError != null) {
    return settingsError;
  }
  if (!hasFrame && (scanStatus === "idle" || scanStatus === "loading")) {
    return "Start Day Scan Simulator with the same date first.";
  }
  return null;
}

function preserveManualExits(
  next: DayOrderPortfolio,
  previous: DayOrderPortfolio,
): DayOrderPortfolio {
  let portfolio = next;
  for (const fill of previous.fills) {
    if (fill.kind !== "exit" || fill.exitReason !== "manual") {
      continue;
    }
    const stillOpen = portfolio.openPositions.some(
      (position) => position.signalKey === fill.signalKey,
    );
    if (!stillOpen) {
      continue;
    }
    portfolio = closeDayOrderPositionAtMark(
      portfolio,
      fill.signalKey,
      fill.price,
      fill.timeIst,
      fill.sessionIndex,
    );
  }
  return portfolio;
}

export function useDayOrderSimulation(): UseDayOrderSimulationResult {
  const {
    analysisDate: scanDate,
    setAnalysisDate,
    data,
    status: scanStatus,
    ruleVariant,
    entryPriceMin,
    entryPriceMax,
    quantity,
    stopLossPct,
    stopLossError,
  } = useDayScanSimulationContext();

  const [orderDate, setOrderDateLocal] = useState(scanDate);
  const [status, setStatus] = useState<DayOrderSimStatus>("idle");
  const [catchingUp, setCatchingUp] = useState(false);
  const [portfolio, setPortfolio] = useState<DayOrderPortfolio>(
    createInitialDayOrderPortfolio,
  );
  const [tradingSymbols, setTradingSymbolsState] = useState<string[]>([]);
  const [settingsOverride, setSettingsOverride] = useState<DayOrderRunSettings | null>(
    null,
  );
  const sharedRunSettings = useMemo<DayOrderRunSettings>(
    () => ({
      quantity,
      minEntryPrice: entryPriceMin,
      maxEntryPrice: entryPriceMax,
      stopLossPct,
      tradingSymbols,
    }),
    [entryPriceMax, entryPriceMin, quantity, stopLossPct, tradingSymbols],
  );
  const runSettings = settingsOverride ?? sharedRunSettings;

  const processedSessionIndexRef = useRef<number | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;
  // Start at idle so a scan restored as already playing still counts as just started.
  const prevScanStatusRef = useRef<typeof scanStatus>("idle");
  const dataRef = useRef(data);
  dataRef.current = data;

  const settingsError =
    stopLossError ?? validateDayOrderRunSettings(runSettings);
  const dateMismatch = orderDate !== scanDate;
  const startBlockedReason = getStartBlockedReason(
    scanStatus,
    data != null,
    dateMismatch,
    settingsError,
  );
  const canStart =
    startBlockedReason == null && status !== "running" && !catchingUp;

  const setOrderDate = useCallback(
    (date: string) => {
      setOrderDateLocal(date);
      setAnalysisDate(date);
    },
    [setAnalysisDate],
  );

  const setRunSettings = useCallback((settings: DayOrderRunSettings) => {
    setSettingsOverride(settings);
  }, []);

  const setTradingSymbols = useCallback((symbols: string[]) => {
    setTradingSymbolsState(symbols);
    setSettingsOverride((current) =>
      current ? { ...current, tradingSymbols: symbols } : current,
    );
  }, []);

  useEffect(() => {
    setOrderDateLocal(scanDate);
  }, [scanDate]);

  const resetPortfolio = useCallback(() => {
    setPortfolio(createInitialDayOrderPortfolio());
    processedSessionIndexRef.current = null;
    setCatchingUp(false);
    setStatus("idle");
  }, []);

  useEffect(() => {
    resetPortfolio();
  }, [orderDate, ruleVariant, resetPortfolio]);

  // The paper book follows the signals currently on the Day Scan Simulator frame.
  useEffect(() => {
    if (!data || dateMismatch || settingsError) {
      return;
    }
    const settings = runSettings;
    setPortfolio((current) =>
      preserveManualExits(applyDayOrderVisibleFrame(data, settings), current),
    );
    processedSessionIndexRef.current = data.simulation.sessionIndex;
  }, [data, dateMismatch, runSettings, settingsError]);

  const start = useCallback(() => {
    if (statusRef.current === "running" || catchingUp) {
      return;
    }
    if (startBlockedReason != null) {
      return;
    }

    const currentData = dataRef.current;
    const settings = { ...runSettings };
    if (currentData) {
      setPortfolio((current) =>
        preserveManualExits(applyDayOrderVisibleFrame(currentData, settings), current),
      );
      processedSessionIndexRef.current = currentData.simulation.sessionIndex;
    }
    setStatus("running");
  }, [startBlockedReason, catchingUp, runSettings]);

  const stop = useCallback(() => {
    setCatchingUp(false);
    setStatus("idle");
    processedSessionIndexRef.current = null;
  }, []);

  // Auto-start paper trading as soon as Day Scan Simulator begins playing.
  useEffect(() => {
    const prev = prevScanStatusRef.current;
    prevScanStatusRef.current = scanStatus;

    const scanJustStarted =
      (scanStatus === "playing" || scanStatus === "paused") &&
      (prev === "idle" || prev === "loading");

    if (
      scanJustStarted &&
      statusRef.current === "idle" &&
      !dateMismatch &&
      startBlockedReason == null
    ) {
      start();
    }
  }, [scanStatus, dateMismatch, startBlockedReason, start]);

  useEffect(() => {
    if (statusRef.current === "running" && !catchingUp && scanStatus === "complete") {
      setStatus("complete");
    }
  }, [scanStatus, catchingUp]);

  const pnl = computeDayOrderPnL(
    portfolio,
    marksMapFromSimulation(data?.marks),
  );

  const closePosition = useCallback((signalKey: string): boolean => {
    const marksMap = marksMapFromSimulation(dataRef.current?.marks);
    let closed = false;
    setPortfolio((current) => {
      const position = current.openPositions.find(
        (row) => row.signalKey === signalKey,
      );
      if (!position) {
        return current;
      }
      const mark = marksMap.get(position.tradingSymbol);
      const exitPrice =
        typeof mark === "number" && Number.isFinite(mark)
          ? mark
          : position.entryPrice;
      if (!Number.isFinite(exitPrice)) {
        return current;
      }
      const timeIst =
        dataRef.current?.simulation.simulatedTimeIst ?? position.entryTimeIst;
      const sessionIdx =
        dataRef.current?.simulation.sessionIndex ??
        processedSessionIndexRef.current ??
        0;
      closed = true;
      return closeDayOrderPositionAtMark(
        current,
        signalKey,
        exitPrice,
        timeIst,
        sessionIdx,
      );
    });
    return closed;
  }, []);

  return {
    orderDate,
    setOrderDate,
    status,
    portfolio,
    pnl,
    marks: data?.marks ?? [],
    canStart,
    startBlockedReason,
    dateMismatch,
    catchingUp,
    runSettings,
    setRunSettings,
    settingsError,
    setTradingSymbols,
    start,
    stop,
    closePosition,
  };
}
