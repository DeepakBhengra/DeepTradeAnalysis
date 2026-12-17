import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEEPPRO4_POLL_MS,
  SIMULATION_INTERVAL_MS,
  useDayScanSimulation,
} from "./useDayScanSimulation";
import { DAY_SCAN_SIMULATION_SESSION_KEY } from "../utils/dayScanSimulationSession";

const { fetchDayScanSimulationMock } = vi.hoisted(() => ({
  fetchDayScanSimulationMock: vi.fn(),
}));

vi.mock("../api/client", () => ({
  fetchDayScanSimulation: fetchDayScanSimulationMock,
}));

function makePayload(
  sessionIndex: number,
  sessionCandleCount = 3,
  date = "2026-06-09",
) {
  const times = ["09:15", "09:30", "09:45", "10:00", "10:15"];
  return {
    date,
    simulation: {
      sessionIndex,
      sessionCandleCount,
      simulatedTimeIst: times[sessionIndex] ?? "09:15",
    },
    entries: [],
    exits: [],
    errors: [],
    summary: {
      stocksScanned: 20,
      stocksWithSignals: 0,
      entryCount: 0,
      exitCount: 0,
      openPositions: 0,
      buyCount: 0,
      sellCount: 0,
      targetsHit: 0,
      avgProfit: null,
      errorCount: 0,
    },
  };
}

describe("useDayScanSimulation", () => {
  beforeEach(() => {
    localStorage.removeItem(DAY_SCAN_SIMULATION_SESSION_KEY);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchDayScanSimulationMock.mockReset();
    fetchDayScanSimulationMock.mockImplementation(async (_date, index) =>
      makePayload(index),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts in idle state and loads first candle on start", async () => {
    const { result } = renderHook(() => useDayScanSimulation("2026-06-09"));

    expect(result.current.status).toBe("idle");

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("playing");
    });

    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-06-09",
      0,
      "all",
      undefined,
    );
    expect(result.current.simulatedTimeIst).toBe("09:15");
  });

  it("passes the selected rule variant to the simulation API", async () => {
    const { result } = renderHook(() =>
      useDayScanSimulation("2026-06-09", "deeppro1"),
    );

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("playing");
    });

    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-06-09",
      0,
      "deeppro1",
      undefined,
    );
  });

  it("sends the Deeppro3 window with the simulation request", async () => {
    const { result } = renderHook(() =>
      useDayScanSimulation("2026-06-09", "deeppro3", () => new Date(), 15),
    );

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("playing");
    });

    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-06-09",
      0,
      "deeppro3",
      { lookbackMinutes: 15 },
    );
  });

  it("pauses and resumes playback", async () => {
    const { result } = renderHook(() => useDayScanSimulation("2026-06-09"));

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("playing");
    });

    act(() => {
      result.current.pause();
    });

    expect(result.current.status).toBe("paused");

    await act(async () => {
      result.current.start();
    });

    expect(result.current.status).toBe("playing");
  });

  it("stops and resets to first candle", async () => {
    const { result } = renderHook(() => useDayScanSimulation("2026-06-09"));

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("playing");
    });

    await act(async () => {
      result.current.stop();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("idle");
    });

    expect(fetchDayScanSimulationMock).toHaveBeenLastCalledWith(
      "2026-06-09",
      0,
      "all",
      undefined,
    );
  });

  it("reloadLatest jumps to the newest session candle and completes on historical dates", async () => {
    const { result } = renderHook(() => useDayScanSimulation("2026-06-09"));

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("playing");
    });

    await act(async () => {
      result.current.reloadLatest();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("complete");
    });

    expect(result.current.sessionIndex).toBe(2);
    expect(result.current.simulatedTimeIst).toBe("09:45");
    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-06-09",
      0,
      "all",
      { refresh: true },
    );
    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-06-09",
      2,
      "all",
      undefined,
    );
  });

  it("opens today's session on the latest candle before now", async () => {
    // 2026-08-18 13:20 IST — 16 session candles already exist, last is 13:00.
    const now = () => new Date("2026-08-18T07:50:00.000Z");
    const times = Array.from({ length: 16 }, (_, index) => {
      const minutes = 9 * 60 + 15 + index * 15;
      const hour = Math.floor(minutes / 60);
      const minute = minutes % 60;
      return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    });

    fetchDayScanSimulationMock.mockImplementation(async (date, index) => {
      const payload = makePayload(index, 16, date);
      payload.simulation.simulatedTimeIst = times[index] ?? "09:15";
      return payload;
    });

    const { result } = renderHook(() =>
      useDayScanSimulation("2026-08-18", "all", now),
    );

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("waiting");
    });

    expect(result.current.sessionIndex).toBe(15);
    expect(result.current.simulatedTimeIst).toBe("13:00");
    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-08-18",
      0,
      "all",
      { refresh: true, commit: false },
    );
    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-08-18",
      15,
      "all",
      undefined,
    );
    expect(fetchDayScanSimulationMock).not.toHaveBeenCalledWith(
      "2026-08-18",
      1,
      "all",
      expect.anything(),
    );
  });

  it("does not mark complete mid-day when live candles are exhausted", async () => {
    // 2026-08-18 13:20 IST — live window still open; feed stuck at 2 candles.
    const now = () => new Date("2026-08-18T07:50:00.000Z");

    fetchDayScanSimulationMock.mockImplementation(async (date, index) =>
      makePayload(Math.min(index, 1), 2, date),
    );

    const { result } = renderHook(() =>
      useDayScanSimulation("2026-08-18", "all", now),
    );

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("waiting");
    });
    expect(result.current.sessionIndex).toBe(1);
    expect(result.current.simulatedTimeIst).toBe("09:30");
    expect(result.current.status).not.toBe("complete");
  });

  it("resumes playback when a live probe discovers a new candle", async () => {
    const now = () => new Date("2026-08-18T07:50:00.000Z");
    let candleCount = 2;
    let refreshes = 0;

    fetchDayScanSimulationMock.mockImplementation(
      async (date, index, _variant, options) => {
        if (options?.refresh) {
          refreshes += 1;
          if (refreshes > 1) {
            candleCount = 3;
          }
        }
        return makePayload(
          Math.min(index, candleCount - 1),
          candleCount,
          date,
        );
      },
    );

    const { result } = renderHook(() =>
      useDayScanSimulation("2026-08-18", "all", now),
    );

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("waiting");
      expect(result.current.sessionIndex).toBe(1);
    });

    // The scheduled live probe force-refreshes, sees growth, and resumes.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(610_000);
    });

    await waitFor(() => {
      expect(result.current.status).toBe("playing");
      expect(result.current.sessionIndex).toBe(2);
      expect(result.current.sessionCandleCount).toBe(3);
    });
    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-08-18",
      0,
      "all",
      { refresh: true, commit: false },
    );
  });

  it("reloadLatest keeps waiting while the live IST window is open", async () => {
    const now = () => new Date("2026-08-18T07:50:00.000Z"); // 13:20 IST
    fetchDayScanSimulationMock.mockImplementation(async (date, index) =>
      makePayload(index, 2, date),
    );

    const { result } = renderHook(() =>
      useDayScanSimulation("2026-08-18", "all", now),
    );

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("waiting");
      expect(result.current.sessionIndex).toBe(1);
    });

    await act(async () => {
      result.current.reloadLatest();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("waiting");
    });

    expect(result.current.sessionIndex).toBe(1);
    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-08-18",
      0,
      "all",
      { refresh: true },
    );
  });

  it("keeps the running scan when the hook remounts", async () => {
    fetchDayScanSimulationMock.mockImplementation(async (_date, index) => ({
      ...makePayload(index),
      entries: [
        {
          tradingSymbol: "INFY",
          side: "BUY",
        },
      ],
    }));

    const first = renderHook(() => useDayScanSimulation("2026-06-09"));
    await act(async () => {
      first.result.current.start();
    });
    await waitFor(() => {
      expect(first.result.current.status).toBe("playing");
    });
    expect(first.result.current.data?.entries).toHaveLength(1);
    expect(localStorage.getItem(DAY_SCAN_SIMULATION_SESSION_KEY)).toBeTruthy();

    first.unmount();
    fetchDayScanSimulationMock.mockClear();

    const second = renderHook(() => useDayScanSimulation("2026-06-09"));
    await act(async () => {
      await Promise.resolve();
    });

    expect(second.result.current.status).toBe("playing");
    expect(second.result.current.simulatedTimeIst).toBe("09:15");
    expect(second.result.current.data?.entries).toHaveLength(1);
    expect(fetchDayScanSimulationMock).not.toHaveBeenCalled();
    second.unmount();
  });

  it("keeps the last frame when a later fetch fails", async () => {
    const { result } = renderHook(() => useDayScanSimulation("2026-06-09"));

    await act(async () => {
      result.current.start();
    });
    await waitFor(() => {
      expect(result.current.status).toBe("playing");
    });

    fetchDayScanSimulationMock.mockRejectedValueOnce(new Error("network down"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SIMULATION_INTERVAL_MS);
    });

    expect(result.current.error).toMatch(/network down/);
    expect(result.current.status).toBe("playing");
    expect(result.current.simulatedTimeIst).toBe("09:15");
    expect(result.current.data?.simulation.sessionIndex).toBe(0);
  });

  it("does not replace Deeppro4 signals with an idle empty read", async () => {
    const signaled = {
      ...makePayload(0, 1, "2026-12-09"),
      entries: [{ tradingSymbol: "INFY", side: "BUY" }],
      deeppro4: {
        phase: "signaled" as const,
        elapsedMs: 300_000,
        windowMs: 300_000,
        symbolCount: 2,
        sampledSymbols: 2,
        note: "Deeppro4 signaled",
      },
    };
    const idle = {
      ...makePayload(0, 1, "2026-12-09"),
      entries: [],
      deeppro4: {
        phase: "idle" as const,
        elapsedMs: 0,
        windowMs: 300_000,
        symbolCount: 2,
        sampledSymbols: 0,
        note: "Press Start",
      },
    };

    fetchDayScanSimulationMock.mockImplementation(async (_date, _index, _variant, options) => {
      if (options?.watch === "start") {
        return signaled;
      }
      return idle;
    });

    const { result, unmount } = renderHook(() =>
      useDayScanSimulation("2026-12-09", "deeppro4"),
    );

    await act(async () => {
      result.current.start();
    });
    await waitFor(() => {
      expect(result.current.status).toBe("playing");
    });
    expect(result.current.data?.entries).toHaveLength(1);

    fetchDayScanSimulationMock.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEEPPRO4_POLL_MS);
    });

    expect(result.current.data?.entries).toHaveLength(1);
    expect(result.current.data?.deeppro4?.note).toBe("Deeppro4 signaled");
    expect(fetchDayScanSimulationMock).not.toHaveBeenCalledWith(
      "2026-12-09",
      0,
      "deeppro4",
      expect.objectContaining({ watch: "start" }),
    );

    fetchDayScanSimulationMock.mockClear();
    unmount();
    expect(fetchDayScanSimulationMock).not.toHaveBeenCalled();
  });

  it("clears a saved run when the date changes", async () => {
    const { result, rerender } = renderHook(
      ({ date }: { date: string }) => useDayScanSimulation(date, "deeppro4"),
      { initialProps: { date: "2026-12-09" } },
    );

    fetchDayScanSimulationMock.mockImplementation(async () => ({
      ...makePayload(0, 1, "2026-12-09"),
      entries: [{ tradingSymbol: "INFY", side: "BUY" }],
      deeppro4: {
        phase: "collecting" as const,
        elapsedMs: 1_000,
        windowMs: 300_000,
        symbolCount: 1,
        sampledSymbols: 1,
        note: "Watching",
      },
    }));

    await act(async () => {
      result.current.start();
    });
    await waitFor(() => {
      expect(result.current.data?.entries).toHaveLength(1);
    });

    fetchDayScanSimulationMock.mockClear();
    rerender({ date: "2026-12-08" });

    await waitFor(() => {
      expect(result.current.status).toBe("idle");
    });
    expect(result.current.data).toBeNull();
    expect(result.current.simulatedTimeIst).toBeNull();
    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-12-09",
      0,
      "deeppro4",
      { watch: "stop" },
    );
    expect(localStorage.getItem(DAY_SCAN_SIMULATION_SESSION_KEY)).toBeNull();
  });

  it("plays a past Deeppro6 date from the 09:15 candle", async () => {
    vi.setSystemTime(new Date("2026-12-17T08:00:00.000Z"));
    fetchDayScanSimulationMock.mockImplementation(async (_date, index) =>
      makePayload(index, 4, "2026-12-16"),
    );
    const { result } = renderHook(() =>
      useDayScanSimulation("2026-12-16", "deeppro6"),
    );

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("playing");
    });
    expect(result.current.simulatedTimeIst).toBe("09:15");
    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-12-16",
      0,
      "deeppro6",
      { minutes: 5 },
    );
    expect(fetchDayScanSimulationMock.mock.calls[0]?.[3]).not.toHaveProperty("watch");
  });

  it("refreshSession re-reads Deeppro6 without opening a new window", async () => {
    vi.setSystemTime(new Date("2026-12-17T08:00:00.000Z"));
    const frame = {
      ...makePayload(0, 1, "2026-12-17"),
      entries: [{ tradingSymbol: "HDFCBANK", side: "BUY" }],
      deeppro6: {
        phase: "collecting" as const,
        elapsedMs: 60_000,
        windowMs: 900_000,
        minutes: 5 as const,
        symbolCount: 100,
        sampledSymbols: 99,
        symbols: [],
        sampledNames: [],
        readingSymbols: [],
        activity: "watching" as const,
        note: "window 4",
      },
    };
    fetchDayScanSimulationMock.mockResolvedValue(frame);

    const { result } = renderHook(() =>
      useDayScanSimulation("2026-12-17", "deeppro6"),
    );

    await act(async () => {
      result.current.refreshSession();
    });

    await waitFor(() => {
      expect(result.current.status).toBe("playing");
    });
    expect(result.current.data?.deeppro6?.note).toBe("window 4");
    expect(result.current.data?.entries).toHaveLength(1);
    expect(fetchDayScanSimulationMock).toHaveBeenCalledWith(
      "2026-12-17",
      0,
      "deeppro6",
      { minutes: 5 },
    );
    expect(fetchDayScanSimulationMock.mock.calls[0]?.[3]).not.toHaveProperty("watch");
  });
});
