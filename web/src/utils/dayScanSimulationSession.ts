import type { DayScanSimulationPayload } from "../types/backtest";
import type { DayScanSimulationVariant } from "./dayScanSimulationVariant";
import type { Deeppro3LookbackMinutes } from "./deeppro3Lookback";
import {
  DEEPPRO5_DEFAULT_MINUTES,
  parseDeeppro5Minutes,
  type Deeppro5Minutes,
} from "./deeppro5Minutes";
import { readLocalStorage, writeLocalStorage } from "./safeStorage";

/** Survives a reload and a new browser tab. Settings already live in localStorage; the run did not. */
export const DAY_SCAN_SIMULATION_SESSION_KEY = "dayscan-simulation-session-v1";

const SESSION_TTL_MS = 18 * 60 * 60 * 1000;

const PERSISTED_STATUSES = ["idle", "playing", "paused", "waiting", "complete"] as const;

export type PersistedSimulationStatus = (typeof PERSISTED_STATUSES)[number];

export interface DayScanSimulationSession {
  analysisDate: string;
  variant: DayScanSimulationVariant;
  lookbackMinutes: Deeppro3LookbackMinutes;
  deeppro5Minutes?: Deeppro5Minutes;
  status: PersistedSimulationStatus;
  data: DayScanSimulationPayload;
  sessionIndex: number;
  sessionCandleCount: number;
  simulatedTimeIst: string | null;
  savedAtMs: number;
}

function isStatus(value: unknown): value is PersistedSimulationStatus {
  return (
    typeof value === "string" &&
    (PERSISTED_STATUSES as readonly string[]).includes(value)
  );
}

function isPayload(value: unknown): value is DayScanSimulationPayload {
  if (!value || typeof value !== "object") {
    return false;
  }
  const payload = value as DayScanSimulationPayload;
  return (
    Array.isArray(payload.entries) &&
    payload.simulation != null &&
    typeof payload.simulation.simulatedTimeIst === "string"
  );
}

export function readDayScanSimulationSession(input: {
  analysisDate: string;
  variant: string;
  lookbackMinutes: number;
  deeppro5Minutes?: number;
  nowMs?: number;
}): DayScanSimulationSession | null {
  const raw = readLocalStorage(DAY_SCAN_SIMULATION_SESSION_KEY);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DayScanSimulationSession>;
    if (parsed.analysisDate !== input.analysisDate) {
      return null;
    }
    if (parsed.variant !== input.variant) {
      return null;
    }
    if (parsed.lookbackMinutes !== input.lookbackMinutes) {
      return null;
    }
    if (
      (input.variant === "deeppro5" || input.variant === "deeppro6") &&
      (parsed.deeppro5Minutes ?? DEEPPRO5_DEFAULT_MINUTES) !==
        (input.deeppro5Minutes ?? DEEPPRO5_DEFAULT_MINUTES)
    ) {
      return null;
    }
    if (!isStatus(parsed.status) || !isPayload(parsed.data)) {
      return null;
    }
    if (typeof parsed.savedAtMs !== "number") {
      return null;
    }
    const nowMs = input.nowMs ?? Date.now();
    if (parsed.savedAtMs > nowMs + 60_000 || nowMs - parsed.savedAtMs > SESSION_TTL_MS) {
      return null;
    }
    return {
      analysisDate: parsed.analysisDate,
      variant: parsed.variant as DayScanSimulationVariant,
      lookbackMinutes: parsed.lookbackMinutes as Deeppro3LookbackMinutes,
      deeppro5Minutes: parseDeeppro5Minutes(parsed.deeppro5Minutes),
      status: parsed.status,
      data: parsed.data,
      sessionIndex:
        typeof parsed.sessionIndex === "number"
          ? parsed.sessionIndex
          : parsed.data.simulation.sessionIndex,
      sessionCandleCount:
        typeof parsed.sessionCandleCount === "number"
          ? parsed.sessionCandleCount
          : parsed.data.simulation.sessionCandleCount,
      simulatedTimeIst:
        typeof parsed.simulatedTimeIst === "string"
          ? parsed.simulatedTimeIst
          : parsed.data.simulation.simulatedTimeIst,
      savedAtMs: parsed.savedAtMs,
    };
  } catch {
    return null;
  }
}

export function writeDayScanSimulationSession(session: DayScanSimulationSession): void {
  writeLocalStorage(DAY_SCAN_SIMULATION_SESSION_KEY, JSON.stringify(session));
}

export function clearDayScanSimulationSession(): void {
  if (typeof localStorage === "undefined") {
    return;
  }
  try {
    localStorage.removeItem(DAY_SCAN_SIMULATION_SESSION_KEY);
  } catch {
    // Ignore private-browsing errors.
  }
}
