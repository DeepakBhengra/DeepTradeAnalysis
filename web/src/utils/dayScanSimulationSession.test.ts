import { describe, expect, it } from "vitest";

import type { DayScanSimulationPayload } from "../types/backtest";
import {
  DAY_SCAN_SIMULATION_SESSION_KEY,
  readDayScanSimulationSession,
  writeDayScanSimulationSession,
} from "./dayScanSimulationSession";

function session(overrides?: { savedAtMs?: number; variant?: "all" | "deeppro4" }) {
  const data = {
    date: "2026-12-09",
    simulation: {
      sessionIndex: 0,
      sessionCandleCount: 1,
      simulatedTimeIst: "12:40",
    },
    entries: [{ tradingSymbol: "INFY" }],
    exits: [],
    errors: [],
    summary: {
      stocksScanned: 1,
      stocksWithSignals: 1,
      entryCount: 1,
      exitCount: 0,
      openPositions: 1,
      buyCount: 1,
      sellCount: 0,
      targetsHit: 0,
      stopsHit: 0,
      avgProfit: null,
      errorCount: 0,
    },
  } as unknown as DayScanSimulationPayload;
  return {
    analysisDate: "2026-12-09",
    variant: overrides?.variant ?? ("deeppro4" as const),
    lookbackMinutes: 5 as const,
    status: "playing" as const,
    data,
    sessionIndex: 0,
    sessionCandleCount: 1,
    simulatedTimeIst: "12:40",
    savedAtMs: overrides?.savedAtMs ?? 1_700_000_000_000,
  };
}

describe("dayScanSimulationSession", () => {
  it("restores a run for the same date and rule", () => {
    const saved = session();
    writeDayScanSimulationSession(saved);
    expect(
      readDayScanSimulationSession({
        analysisDate: "2026-12-09",
        variant: "deeppro4",
        lookbackMinutes: 5,
        nowMs: saved.savedAtMs + 1_000,
      })?.data.entries,
    ).toHaveLength(1);
  });

  it("ignores a run for a different rule or an expired save", () => {
    writeDayScanSimulationSession(session());
    expect(
      readDayScanSimulationSession({
        analysisDate: "2026-12-09",
        variant: "all",
        lookbackMinutes: 5,
        nowMs: session().savedAtMs + 1_000,
      }),
    ).toBeNull();

    const stale = session({ savedAtMs: 1_000 });
    writeDayScanSimulationSession(stale);
    expect(
      readDayScanSimulationSession({
        analysisDate: "2026-12-09",
        variant: "deeppro4",
        lookbackMinutes: 5,
        nowMs: stale.savedAtMs + 19 * 60 * 60 * 1000,
      }),
    ).toBeNull();
    expect(localStorage.getItem(DAY_SCAN_SIMULATION_SESSION_KEY)).toBeTruthy();
  });
});
