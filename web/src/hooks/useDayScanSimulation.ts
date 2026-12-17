import { useCallback, useEffect, useRef, useState } from "react";
import { fetchDayScanSimulation } from "../api/client";
import type { DayScanSimulationPayload } from "../types/backtest";
import type { DayScanSimulationVariant } from "../utils/dayScanSimulationVariant";
import { barMinutesForSimulationVariant } from "../utils/dayScanSimulationVariant";
import {
  DEEPPRO3_DEFAULT_LOOKBACK,
  type Deeppro3LookbackMinutes,
} from "../utils/deeppro3Lookback";
import {
  DEEPPRO5_DEFAULT_MINUTES,
  type Deeppro5Minutes,
} from "../utils/deeppro5Minutes";
import {
  clearDayScanSimulationSession,
  readDayScanSimulationSession,
  writeDayScanSimulationSession,
} from "../utils/dayScanSimulationSession";
import {
  msUntilNextBarIst,
  shouldLiveRefreshDayScan,
  todayIstDateKey,
} from "../utils/istTime";

export const SIMULATION_INTERVAL_MS = 10_000;

export type SimulationStatus =
  | "idle"
  | "loading"
  | "playing"
  | "paused"
  | "waiting"
  | "complete";

interface UseDayScanSimulationResult {
  data: DayScanSimulationPayload | null;
  loading: boolean;
  error: string | null;
  status: SimulationStatus;
  sessionIndex: number;
  sessionCandleCount: number;
  simulatedTimeIst: string | null;
  start: () => void;
  pause: () => void;
  stop: () => void;
  /** Re-fetch the latest available candle frame (used for IST-today auto-refresh). */
  reloadLatest: () => void;
  /** Re-fetch the candle currently on screen (stop-loss / profit changes). */
  refetchCurrent: () => void;
  /** Reload the frame on screen and keep the live watch running. */
  refreshSession: () => void;
}

interface FetchOptions {
  refresh?: boolean;
  /** When false, return the payload without moving the visible candle. */
  commit?: boolean;
  /** Deeppro4 or Deeppro5 live order-book watch. */
  watch?: "start" | "stop";
  minutes?: number;
}

export const DEEPPRO4_POLL_MS = 3_000;

function isLiveBookVariant(variant: DayScanSimulationVariant, date: string): boolean {
  if (variant === "deeppro6" && date !== todayIstDateKey()) {
    return false;
  }
  return variant === "deeppro4" || variant === "deeppro5" || variant === "deeppro6";
}

function liveBookPhase(payload: DayScanSimulationPayload | null): string | undefined {
  return payload?.deeppro4?.phase ?? payload?.deeppro5?.phase ?? payload?.deeppro6?.phase;
}

export function useDayScanSimulation(
  analysisDate: string,
  variant: DayScanSimulationVariant = "all",
  now: () => Date = () => new Date(),
  lookbackMinutes: Deeppro3LookbackMinutes = DEEPPRO3_DEFAULT_LOOKBACK,
  deeppro5Minutes: Deeppro5Minutes = DEEPPRO5_DEFAULT_MINUTES,
): UseDayScanSimulationResult {
  const restoredRef = useRef(
    readDayScanSimulationSession({
      analysisDate,
      variant,
      lookbackMinutes,
      deeppro5Minutes,
    }),
  );
  const restored = restoredRef.current;
  const [data, setData] = useState<DayScanSimulationPayload | null>(
    restored?.data ?? null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<SimulationStatus>(restored?.status ?? "idle");
  const [sessionIndex, setSessionIndex] = useState(restored?.sessionIndex ?? 0);
  const [sessionCandleCount, setSessionCandleCount] = useState(
    restored?.sessionCandleCount ?? 0,
  );
  const [simulatedTimeIst, setSimulatedTimeIst] = useState<string | null>(
    restored?.simulatedTimeIst ?? null,
  );

  const requestIdRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const waitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionIndexRef = useRef(restored?.sessionIndex ?? 0);
  const sessionCandleCountRef = useRef(restored?.sessionCandleCount ?? 0);
  const statusRef = useRef<SimulationStatus>(restored?.status ?? "idle");
  const dataRef = useRef<DayScanSimulationPayload | null>(restored?.data ?? null);
  dataRef.current = data;
  const analysisDateRef = useRef(analysisDate);
  const nowRef = useRef(now);
  const variantRef = useRef(variant);
  variantRef.current = variant;
  const deeppro5MinutesRef = useRef(deeppro5Minutes);
  deeppro5MinutesRef.current = deeppro5Minutes;

  useEffect(() => {
    analysisDateRef.current = analysisDate;
  }, [analysisDate]);

  useEffect(() => {
    nowRef.current = now;
  }, [now]);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const clearWaitTimer = useCallback(() => {
    if (waitTimerRef.current) {
      clearTimeout(waitTimerRef.current);
      waitTimerRef.current = null;
    }
  }, []);

  const fetchAtIndex = useCallback(
    async (
      index: number,
      options?: FetchOptions,
    ): Promise<DayScanSimulationPayload | null> => {
      const requestId = ++requestIdRef.current;

      try {
        const payload = await fetchDayScanSimulation(
          analysisDate,
          index,
          variant,
          variant === "deeppro3"
            ? { ...options, lookbackMinutes }
            : variant === "deeppro5" || variant === "deeppro6"
              ? { ...options, minutes: deeppro5Minutes }
              : options,
        );

        if (requestId !== requestIdRef.current) {
          return null;
        }

        setError(null);
        // A lost server watch answers "idle" with no rows. Keep the frame already on screen.
        const keepExisting =
          options?.watch !== "start" &&
          dataRef.current != null &&
          dataRef.current.entries.length > 0 &&
          payload.entries.length === 0 &&
          liveBookPhase(payload) === "idle" &&
          (payload.deeppro4 != null || payload.deeppro5 != null || payload.deeppro6 != null);
        if (keepExisting) {
          return dataRef.current;
        }
        if (options?.commit === false) {
          return payload;
        }

        dataRef.current = payload;
        setData(payload);
        setSessionIndex(payload.simulation.sessionIndex);
        sessionIndexRef.current = payload.simulation.sessionIndex;

        const count = payload.simulation.sessionCandleCount;
        setSessionCandleCount(count);
        sessionCandleCountRef.current = count;
        setSimulatedTimeIst(payload.simulation.simulatedTimeIst);

        return payload;
      } catch (err) {
        if (requestId !== requestIdRef.current) {
          return null;
        }

        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        return null;
      }
    },
    [analysisDate, deeppro5Minutes, lookbackMinutes, variant],
  );

  const shouldKeepWaitingForLiveCandles = useCallback((): boolean => {
    return shouldLiveRefreshDayScan(analysisDateRef.current, nowRef.current());
  }, []);

  const finishComplete = useCallback(() => {
    clearTimer();
    clearWaitTimer();
    setStatus("complete");
    statusRef.current = "complete";
  }, [clearTimer, clearWaitTimer]);

  const scheduleLiveCandleWaitRef = useRef<() => void>(() => {});

  const probeForNextLiveCandle = useCallback(async () => {
    if (statusRef.current !== "waiting") {
      return;
    }
    if (!shouldKeepWaitingForLiveCandles()) {
      finishComplete();
      return;
    }

    const previousCount = sessionCandleCountRef.current;
    const nextIndex = sessionIndexRef.current + 1;

    setLoading(true);
    setError(null);

    // Force re-prefetch so newly completed 15m candles extend sessionCandleCount.
    // Do not commit candle 0 onto the screen; that flash looks like a refresh.
    const probe = await fetchAtIndex(0, { refresh: true, commit: false });
    if (statusRef.current !== "waiting") {
      setLoading(false);
      return;
    }

    if (!probe) {
      setLoading(false);
      scheduleLiveCandleWaitRef.current();
      return;
    }

    const newCount = probe.simulation.sessionCandleCount;
    if (newCount > previousCount && nextIndex < newCount) {
      const next = await fetchAtIndex(nextIndex);
      setLoading(false);
      if (statusRef.current !== "waiting") {
        return;
      }
      if (!next) {
        scheduleLiveCandleWaitRef.current();
        return;
      }
      setStatus("playing");
      statusRef.current = "playing";
      clearWaitTimer();
      timerRef.current = setInterval(() => {
        void advanceRef.current();
      }, SIMULATION_INTERVAL_MS);
      return;
    }

    // Still no new candle — restore the last frame we were on, then wait again.
    if (sessionIndexRef.current > 0 || previousCount > 0) {
      await fetchAtIndex(sessionIndexRef.current);
    }
    setLoading(false);
    if (statusRef.current === "waiting") {
      scheduleLiveCandleWaitRef.current();
    }
  }, [
    clearWaitTimer,
    fetchAtIndex,
    finishComplete,
    shouldKeepWaitingForLiveCandles,
  ]);

  const enterLiveWait = useCallback(
    (options?: { probeImmediately?: boolean }) => {
      clearTimer();
      clearWaitTimer();
      setStatus("waiting");
      statusRef.current = "waiting";
      if (options?.probeImmediately === false) {
        scheduleLiveCandleWaitRef.current();
        return;
      }
      // Probe right away — the in-memory session may be stale vs the live clock.
      void probeForNextLiveCandle();
    },
    [clearTimer, clearWaitTimer, probeForNextLiveCandle],
  );

  const scheduleLiveCandleWait = useCallback(() => {
    clearWaitTimer();
    if (!shouldKeepWaitingForLiveCandles()) {
      if (statusRef.current === "waiting") {
        finishComplete();
      }
      return;
    }

    const delayMs = msUntilNextBarIst(
      barMinutesForSimulationVariant(variant),
      nowRef.current(),
    );
    waitTimerRef.current = setTimeout(() => {
      void probeForNextLiveCandle();
    }, delayMs);
  }, [
    clearWaitTimer,
    finishComplete,
    probeForNextLiveCandle,
    shouldKeepWaitingForLiveCandles,
    variant,
  ]);

  scheduleLiveCandleWaitRef.current = scheduleLiveCandleWait;

  const advanceRef = useRef<() => Promise<void>>(async () => {});

  const advance = useCallback(async () => {
    const nextIndex = sessionIndexRef.current + 1;
    const maxIndex = sessionCandleCountRef.current - 1;

    if (nextIndex > maxIndex) {
      if (shouldKeepWaitingForLiveCandles()) {
        enterLiveWait();
        return;
      }
      finishComplete();
      return;
    }

    setLoading(true);
    await fetchAtIndex(nextIndex);
    setLoading(false);
  }, [
    enterLiveWait,
    fetchAtIndex,
    finishComplete,
    shouldKeepWaitingForLiveCandles,
  ]);

  advanceRef.current = advance;

  const startTimer = useCallback(() => {
    clearTimer();
    timerRef.current = setInterval(() => {
      void advance();
    }, SIMULATION_INTERVAL_MS);
  }, [advance, clearTimer]);

  const startDeeppro4Poll = useCallback(() => {
    clearTimer();
    timerRef.current = setInterval(() => {
      void fetchAtIndex(0);
    }, DEEPPRO4_POLL_MS);
  }, [clearTimer, fetchAtIndex]);

  const start = useCallback(() => {
    void (async () => {
      if (statusRef.current === "playing" || statusRef.current === "waiting") {
        return;
      }

      if (isLiveBookVariant(variantRef.current, analysisDateRef.current)) {
        if (statusRef.current === "paused") {
          setStatus("playing");
          statusRef.current = "playing";
          startDeeppro4Poll();
          return;
        }

        clearTimer();
        clearWaitTimer();
        setLoading(true);
        setError(null);
        setStatus("loading");
        statusRef.current = "loading";
        sessionIndexRef.current = 0;
        const payload = await fetchAtIndex(0, { refresh: true, watch: "start" });
        setLoading(false);
        if (!payload || statusRef.current !== "loading") {
          if (statusRef.current === "loading") {
            setStatus("idle");
            statusRef.current = "idle";
          }
          return;
        }
        if (liveBookPhase(payload) === "historical") {
          setStatus("complete");
          statusRef.current = "complete";
          return;
        }
        setStatus("playing");
        statusRef.current = "playing";
        startDeeppro4Poll();
        return;
      }

      if (statusRef.current === "paused") {
        const maxIndex = sessionCandleCountRef.current - 1;
        if (
          sessionIndexRef.current >= maxIndex &&
          shouldKeepWaitingForLiveCandles()
        ) {
          enterLiveWait();
          return;
        }
        setStatus("playing");
        statusRef.current = "playing";
        startTimer();
        return;
      }

      clearTimer();
      clearWaitTimer();
      setLoading(true);
      setError(null);
      setStatus("loading");
      statusRef.current = "loading";
      sessionIndexRef.current = 0;

      const live = shouldKeepWaitingForLiveCandles();
      // Today's session already has candles before the current clock.
      // Open that latest candle instead of replaying from 09:15.
      const payload = await fetchAtIndex(
        0,
        live ? { refresh: true, commit: false } : undefined,
      );

      if (!payload) {
        setLoading(false);
        setStatus("idle");
        statusRef.current = "idle";
        return;
      }

      const maxIndex = Math.max(0, payload.simulation.sessionCandleCount - 1);
      if (live) {
        const latest =
          maxIndex > 0 ? await fetchAtIndex(maxIndex) : await fetchAtIndex(0);
        setLoading(false);
        if (!latest || statusRef.current !== "loading") {
          if (statusRef.current === "loading") {
            setStatus("idle");
            statusRef.current = "idle";
          }
          return;
        }
        enterLiveWait({ probeImmediately: false });
        return;
      }

      setLoading(false);
      if (maxIndex <= 0 && shouldKeepWaitingForLiveCandles()) {
        enterLiveWait();
        return;
      }

      setStatus("playing");
      statusRef.current = "playing";
      startTimer();
    })();
  }, [
    clearTimer,
    clearWaitTimer,
    enterLiveWait,
    fetchAtIndex,
    shouldKeepWaitingForLiveCandles,
    startDeeppro4Poll,
    startTimer,
  ]);

  const pause = useCallback(() => {
    if (
      statusRef.current !== "playing" &&
      statusRef.current !== "waiting"
    ) {
      return;
    }
    clearTimer();
    clearWaitTimer();
    setStatus("paused");
    statusRef.current = "paused";
  }, [clearTimer, clearWaitTimer]);

  const reset = useCallback(() => {
    clearTimer();
    clearWaitTimer();
    requestIdRef.current += 1;
    setStatus("idle");
    statusRef.current = "idle";
    setSessionIndex(0);
    sessionIndexRef.current = 0;
    setSimulatedTimeIst(null);
    setData(null);
    setError(null);
    setSessionCandleCount(0);
    sessionCandleCountRef.current = 0;
    dataRef.current = null;
    setLoading(false);
    clearDayScanSimulationSession();
  }, [clearTimer, clearWaitTimer]);

  const stop = useCallback(() => {
    clearTimer();
    clearWaitTimer();
    requestIdRef.current += 1;
    const requestId = requestIdRef.current;
    setStatus("idle");
    statusRef.current = "idle";
    setSessionIndex(0);
    sessionIndexRef.current = 0;
    setError(null);

    void (async () => {
      setLoading(true);
      const payload = await fetchAtIndex(
        0,
        isLiveBookVariant(variantRef.current, analysisDateRef.current)
          ? {
              watch: "stop",
              ...(variantRef.current === "deeppro5" || variantRef.current === "deeppro6"
                ? { minutes: deeppro5MinutesRef.current }
                : {}),
            }
          : undefined,
      );
      if (requestId !== requestIdRef.current) {
        return;
      }
      setLoading(false);
      if (!payload && !dataRef.current) {
        setData(null);
        setSessionCandleCount(0);
        sessionCandleCountRef.current = 0;
        setSimulatedTimeIst(null);
      }
    })();
  }, [clearTimer, clearWaitTimer, fetchAtIndex]);

  /**
   * Stop playback and jump to the newest session candle for this date/variant.
   * Used when auto-refreshing a live (IST today) simulation.
   * Force-refreshes candles so the session can grow mid-day.
   */
  const reloadLatest = useCallback(() => {
    if (isLiveBookVariant(variantRef.current, analysisDateRef.current)) {
      return;
    }
    void (async () => {
      const previousStatus = statusRef.current;
      clearTimer();
      clearWaitTimer();
      setLoading(true);
      setError(null);
      setStatus("loading");
      statusRef.current = "loading";

      const restorePrevious = () => {
        setLoading(false);
        if (statusRef.current !== "loading") {
          return;
        }
        const next =
          dataRef.current && previousStatus !== "loading" ? previousStatus : "idle";
        setStatus(next);
        statusRef.current = next;
        if (next === "playing") {
          startTimer();
        } else if (next === "waiting") {
          scheduleLiveCandleWait();
        }
      };

      const first = await fetchAtIndex(0, { refresh: true });
      if (!first) {
        restorePrevious();
        return;
      }

      const lastIndex = Math.max(0, first.simulation.sessionCandleCount - 1);
      if (lastIndex > 0) {
        const latest = await fetchAtIndex(lastIndex);
        if (!latest) {
          restorePrevious();
          return;
        }
      }

      setLoading(false);

      if (shouldKeepWaitingForLiveCandles()) {
        // Candles were just force-refreshed; schedule the next boundary probe.
        enterLiveWait({ probeImmediately: false });
        return;
      }

      setStatus("complete");
      statusRef.current = "complete";
    })();
  }, [
    clearTimer,
    clearWaitTimer,
    enterLiveWait,
    fetchAtIndex,
    scheduleLiveCandleWait,
    shouldKeepWaitingForLiveCandles,
    startTimer,
  ]);

  const controlsRef = useRef({ analysisDate, variant, lookbackMinutes, deeppro5Minutes });
  const skipPersistRef = useRef(false);

  useEffect(() => {
    const previous = controlsRef.current;
    const changed =
      previous.analysisDate !== analysisDate ||
      previous.variant !== variant ||
      previous.lookbackMinutes !== lookbackMinutes ||
      previous.deeppro5Minutes !== deeppro5Minutes;
    controlsRef.current = { analysisDate, variant, lookbackMinutes, deeppro5Minutes };
    if (!changed) {
      return;
    }
    skipPersistRef.current = true;
    if (
      previous.variant === "deeppro4" ||
      previous.variant === "deeppro5" ||
      previous.variant === "deeppro6"
    ) {
      void fetchDayScanSimulation(previous.analysisDate, 0, previous.variant, {
        watch: "stop",
        ...(previous.variant === "deeppro5" || previous.variant === "deeppro6"
          ? { minutes: previous.deeppro5Minutes }
          : {}),
      }).catch(() => undefined);
    }
    reset();
  }, [analysisDate, deeppro5Minutes, lookbackMinutes, variant, reset]);

  useEffect(() => {
    if (skipPersistRef.current) {
      skipPersistRef.current = false;
      return;
    }
    if (!data || status === "loading") {
      return;
    }
    const statusToSave = status === "idle" ? "idle" : status;
    if (
      statusToSave === "idle" &&
      data.entries.length === 0 &&
      !data.deeppro4 &&
      !data.deeppro5 &&
      !data.deeppro6
    ) {
      return;
    }
    writeDayScanSimulationSession({
      analysisDate,
      variant,
      lookbackMinutes,
      deeppro5Minutes,
      status: statusToSave,
      data,
      sessionIndex,
      sessionCandleCount,
      simulatedTimeIst,
      savedAtMs: Date.now(),
    });
  }, [
    analysisDate,
    data,
    deeppro5Minutes,
    lookbackMinutes,
    sessionCandleCount,
    sessionIndex,
    simulatedTimeIst,
    status,
    variant,
  ]);

  // Resume timers for a restored run. Do not call Start — that opens a new window.
  useEffect(() => {
    const saved = restoredRef.current;
    if (!saved || (saved.status !== "playing" && saved.status !== "waiting")) {
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || statusRef.current !== saved.status) {
        return;
      }
      if (saved.status === "playing") {
        if (isLiveBookVariant(variantRef.current, analysisDateRef.current)) {
          startDeeppro4Poll();
        } else {
          startTimer();
        }
        return;
      }
      scheduleLiveCandleWait();
    });
    return () => {
      cancelled = true;
    };
  }, [scheduleLiveCandleWait, startDeeppro4Poll, startTimer]);

  useEffect(() => {
    return () => {
      clearTimer();
      clearWaitTimer();
    };
  }, [clearTimer, clearWaitTimer]);

  const refetchCurrent = useCallback(() => {
    if (sessionCandleCountRef.current <= 0 && statusRef.current === "idle") {
      return;
    }
    void fetchAtIndex(sessionIndexRef.current);
  }, [fetchAtIndex]);

  const refreshSession = useCallback(() => {
    if (!isLiveBookVariant(variantRef.current, analysisDateRef.current)) {
      reloadLatest();
      return;
    }
    void (async () => {
      setLoading(true);
      setError(null);
      const payload = await fetchAtIndex(0);
      setLoading(false);
      if (!payload) {
        return;
      }
      const phase = liveBookPhase(payload);
      if (phase === "historical") {
        clearTimer();
        setStatus("complete");
        statusRef.current = "complete";
        return;
      }
      if (statusRef.current === "paused") {
        return;
      }
      if (
        statusRef.current === "playing" ||
        phase === "collecting" ||
        phase === "signaled"
      ) {
        setStatus("playing");
        statusRef.current = "playing";
        startDeeppro4Poll();
      }
    })();
  }, [clearTimer, fetchAtIndex, reloadLatest, startDeeppro4Poll]);

  return {
    data,
    loading,
    error,
    status,
    sessionIndex,
    sessionCandleCount,
    simulatedTimeIst,
    start,
    pause,
    stop,
    reloadLatest,
    refetchCurrent,
    refreshSession,
  };
}
