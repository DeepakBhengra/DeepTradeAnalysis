import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import {
  useDayScanSimulation,
  type SimulationStatus,
} from "../hooks/useDayScanSimulation";
import { useSamcoProfitPct } from "../hooks/useSamcoProfitPct";
import { useSharedSamcoSync } from "../hooks/useSharedSamcoSync";
import type { DayScanSimulationPayload } from "../types/backtest";
import {
  DEFAULT_DAY_SCAN_ENTRY_PRICE_MAX,
  DEFAULT_DAY_SCAN_ENTRY_PRICE_MIN,
  filterDayScanSimulationPayloadByEntryPrice,
  parseDayScanEntryPriceInput,
} from "../utils/dayScanEntryPriceFilter";
import {
  DAY_SCAN_SIMULATION_VARIANT_LABEL,
  parseDayScanSimulationVariant,
  type DayScanSimulationVariant,
} from "../utils/dayScanSimulationVariant";
import {
  useDeeppro3Lookback,
  type Deeppro3LookbackMinutes,
} from "../utils/deeppro3Lookback";
import {
  useDeeppro5Minutes,
  type Deeppro5Minutes,
} from "../utils/deeppro5Minutes";
import { todayIstDateKey } from "../utils/istTime";
import { readLocalStorage, writeLocalStorage } from "../utils/safeStorage";
import {
  DEFAULT_SHARED_QUANTITY,
  SHARED_QUANTITY_STORAGE_KEY,
  SHARED_STOP_LOSS_STORAGE_KEY,
  parseSharedQuantity,
  parseSharedStopLossInput,
  sharedStopLossInputError,
} from "../utils/sharedTradeSettings";

const VARIANT_STORAGE_KEY = "dayscan-simulation-variant";
const ENTRY_MIN_STORAGE_KEY = "dayscan-simulation-entry-price-min";
const ENTRY_MAX_STORAGE_KEY = "dayscan-simulation-entry-price-max";

function readStoredVariant(): DayScanSimulationVariant {
  return parseDayScanSimulationVariant(readLocalStorage(VARIANT_STORAGE_KEY));
}

function readStoredPrice(key: string, fallback: number): string {
  const stored = readLocalStorage(key);
  if (stored == null || stored.trim() === "") {
    return String(fallback);
  }
  const parsed = Number(stored);
  return Number.isFinite(parsed) ? String(parsed) : String(fallback);
}

export interface DayScanSimulationContextValue {
  analysisDate: string;
  setAnalysisDate: (date: string) => void;
  ruleVariant: DayScanSimulationVariant;
  setRuleVariant: (variant: DayScanSimulationVariant) => void;
  ruleVariantLabel: string;
  deeppro3Lookback: Deeppro3LookbackMinutes;
  setDeeppro3Lookback: (minutes: Deeppro3LookbackMinutes) => void;
  deeppro5Minutes: Deeppro5Minutes;
  setDeeppro5Minutes: (minutes: Deeppro5Minutes) => void;
  entryPriceMinInput: string;
  entryPriceMaxInput: string;
  setEntryPriceMinInput: (value: string) => void;
  setEntryPriceMaxInput: (value: string) => void;
  entryPriceMin: number;
  entryPriceMax: number;
  quantityInput: string;
  setQuantityInput: (value: string) => void;
  quantity: number;
  stopLossPctInput: string;
  setStopLossPctInput: (value: string) => void;
  /** null when blank or 0 (stop-loss off). */
  stopLossPct: number | null;
  stopLossError: string | null;
  profitPct: number;
  setProfitPct: (next: number) => Promise<unknown>;
  profitPctSaving: boolean;
  /** Last shared-settings / Samco signal note. */
  sharedSyncNote: string | null;
  /** Unfiltered candle payload from the API. */
  rawData: DayScanSimulationPayload | null;
  /** Entry-price-filtered payload shared with Day Order Simulator. */
  data: DayScanSimulationPayload | null;
  filteredOutEntryCount: number;
  loading: boolean;
  error: string | null;
  status: SimulationStatus;
  sessionIndex: number;
  sessionCandleCount: number;
  simulatedTimeIst: string | null;
  start: () => void;
  pause: () => void;
  stop: () => void;
  reloadLatest: () => void;
  refreshSession: () => void;
}

const DayScanSimulationContext = createContext<DayScanSimulationContextValue | null>(
  null,
);

export function DayScanSimulationProvider({ children }: { children: ReactNode }) {
  const [analysisDate, setAnalysisDate] = useState(todayIstDateKey);
  const [ruleVariant, setRuleVariantState] =
    useState<DayScanSimulationVariant>(readStoredVariant);
  const [deeppro3Lookback, setDeeppro3Lookback] = useDeeppro3Lookback();
  const [deeppro5Minutes, setDeeppro5Minutes] = useDeeppro5Minutes();
  const [entryPriceMinInput, setEntryPriceMinInputState] = useState(() =>
    readStoredPrice(ENTRY_MIN_STORAGE_KEY, DEFAULT_DAY_SCAN_ENTRY_PRICE_MIN),
  );
  const [entryPriceMaxInput, setEntryPriceMaxInputState] = useState(() =>
    readStoredPrice(ENTRY_MAX_STORAGE_KEY, DEFAULT_DAY_SCAN_ENTRY_PRICE_MAX),
  );
  const [quantityInput, setQuantityInputState] = useState(() => {
    const stored = readLocalStorage(SHARED_QUANTITY_STORAGE_KEY);
    return stored == null || stored.trim() === ""
      ? String(DEFAULT_SHARED_QUANTITY)
      : stored;
  });
  const [stopLossPctInput, setStopLossPctInputState] = useState(() => {
    const stored = readLocalStorage(SHARED_STOP_LOSS_STORAGE_KEY);
    return stored ?? "";
  });
  const simulation = useDayScanSimulation(
    analysisDate,
    ruleVariant,
    () => new Date(),
    deeppro3Lookback,
    deeppro5Minutes,
  );
  const profit = useSamcoProfitPct(true);

  const setRuleVariant = (variant: DayScanSimulationVariant) => {
    setRuleVariantState(variant);
    writeLocalStorage(VARIANT_STORAGE_KEY, variant);
  };

  const setEntryPriceMinInput = (value: string) => {
    setEntryPriceMinInputState(value);
    writeLocalStorage(ENTRY_MIN_STORAGE_KEY, value);
  };

  const setEntryPriceMaxInput = (value: string) => {
    setEntryPriceMaxInputState(value);
    writeLocalStorage(ENTRY_MAX_STORAGE_KEY, value);
  };

  const setQuantityInput = (value: string) => {
    setQuantityInputState(value);
    writeLocalStorage(SHARED_QUANTITY_STORAGE_KEY, value);
  };

  const setStopLossPctInput = (value: string) => {
    setStopLossPctInputState(value);
    writeLocalStorage(SHARED_STOP_LOSS_STORAGE_KEY, value);
  };

  const entryPriceMin = parseDayScanEntryPriceInput(
    entryPriceMinInput,
    DEFAULT_DAY_SCAN_ENTRY_PRICE_MIN,
  );
  const entryPriceMax = parseDayScanEntryPriceInput(
    entryPriceMaxInput,
    DEFAULT_DAY_SCAN_ENTRY_PRICE_MAX,
  );
  const parsedQuantity = parseSharedQuantity(quantityInput);
  const quantity = parsedQuantity ?? Number.NaN;
  const stopLossPct = parseSharedStopLossInput(stopLossPctInput);
  const stopLossError = sharedStopLossInputError(stopLossPctInput);

  const data = useMemo(() => {
    if (!simulation.data) {
      return null;
    }
    return filterDayScanSimulationPayloadByEntryPrice(
      simulation.data,
      entryPriceMin,
      entryPriceMax,
    );
  }, [simulation.data, entryPriceMin, entryPriceMax]);

  const { note: sharedSyncNote } = useSharedSamcoSync({
    ruleVariant,
    entryPriceMin,
    entryPriceMax,
    quantityInput,
    stopLossPctInput,
    setQuantityInput,
    setStopLossPctInput,
    data,
    refetchCurrent: simulation.refetchCurrent,
  });

  const setProfitPct = async (next: number) => {
    const saved = await profit.setProfitPct(next);
    simulation.refetchCurrent();
    return saved;
  };

  const filteredOutEntryCount = simulation.data
    ? simulation.data.entries.length - (data?.entries.length ?? 0)
    : 0;

  const value: DayScanSimulationContextValue = {
    analysisDate,
    setAnalysisDate,
    ruleVariant,
    setRuleVariant,
    ruleVariantLabel: DAY_SCAN_SIMULATION_VARIANT_LABEL[ruleVariant],
    deeppro3Lookback,
    setDeeppro3Lookback,
    deeppro5Minutes,
    setDeeppro5Minutes,
    entryPriceMinInput,
    entryPriceMaxInput,
    setEntryPriceMinInput,
    setEntryPriceMaxInput,
    entryPriceMin,
    entryPriceMax,
    quantityInput,
    setQuantityInput,
    quantity,
    stopLossPctInput,
    setStopLossPctInput,
    stopLossPct,
    stopLossError,
    profitPct: profit.profitPct,
    setProfitPct,
    profitPctSaving: profit.saving,
    sharedSyncNote,
    rawData: simulation.data,
    data,
    filteredOutEntryCount,
    loading: simulation.loading,
    error: simulation.error,
    status: simulation.status,
    sessionIndex: simulation.sessionIndex,
    sessionCandleCount: simulation.sessionCandleCount,
    simulatedTimeIst: simulation.simulatedTimeIst,
    start: simulation.start,
    pause: simulation.pause,
    stop: simulation.stop,
    reloadLatest: simulation.reloadLatest,
    refreshSession: simulation.refreshSession,
  };

  return (
    <DayScanSimulationContext.Provider value={value}>
      {children}
    </DayScanSimulationContext.Provider>
  );
}

export function useDayScanSimulationContext(): DayScanSimulationContextValue {
  const context = useContext(DayScanSimulationContext);
  if (!context) {
    throw new Error(
      "useDayScanSimulationContext must be used within DayScanSimulationProvider",
    );
  }
  return context;
}
