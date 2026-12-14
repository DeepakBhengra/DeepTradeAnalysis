import { useCallback, useEffect, useRef, useState } from "react";
import { fetchDashboard } from "../api/client";
import type { DashboardPayload } from "../types/dashboard";
import {
  readDashboardView,
  writeDashboardView,
} from "../utils/dashboardViewCache";

const POLL_INTERVAL_MS = 60_000;

function payloadMatchesDate(
  payload: DashboardPayload,
  requestedDate: string | null,
): boolean {
  const payloadDate = payload.analysisDate ?? null;
  return payloadDate === requestedDate;
}

function mismatchMessage(
  payload: DashboardPayload,
  requestedDate: string | null,
): string {
  const payloadDate = payload.analysisDate ?? null;

  if (requestedDate != null && payloadDate == null) {
    return (
      "Historical backtesting requires a restarted API server. " +
      "Stop any process on port 3001, then run: npm run dev:dashboard"
    );
  }

  return `Dashboard date mismatch: expected ${requestedDate ?? "live"}, received ${payloadDate ?? "live"}.`;
}

export function useDashboardData(
  symbol: string,
  analysisDate: string | null,
) {
  const restored = readDashboardView(symbol, analysisDate);
  const [data, setData] = useState<DashboardPayload | null>(restored);
  const [loading, setLoading] = useState(restored == null);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const controlsRef = useRef<{ symbol: string; analysisDate: string | null } | null>(
    null,
  );

  const refresh = useCallback(async () => {
    const requestId = ++requestIdRef.current;

    try {
      const payload = await fetchDashboard(symbol, analysisDate);

      if (requestId !== requestIdRef.current) {
        return;
      }

      if (!payloadMatchesDate(payload, analysisDate)) {
        setData(null);
        setError(mismatchMessage(payload, analysisDate));
        return;
      }

      setData(payload);
      setError(null);
      writeDashboardView(symbol, analysisDate, payload);
    } catch (err) {
      if (requestId !== requestIdRef.current) {
        return;
      }

      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      setData((current) =>
        current && payloadMatchesDate(current, analysisDate) ? current : null,
      );
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [symbol, analysisDate]);

  useEffect(() => {
    const next = { symbol, analysisDate };
    const previous = controlsRef.current;
    const sameRequest =
      previous != null &&
      previous.symbol === next.symbol &&
      previous.analysisDate === next.analysisDate;
    controlsRef.current = next;

    const saved = readDashboardView(symbol, analysisDate);
    const skipFetch = sameRequest || (previous == null && saved != null);

    if (!sameRequest && previous == null && saved) {
      setData(saved);
      setLoading(false);
      setError(null);
    } else if (!skipFetch) {
      if (saved) {
        setData(saved);
      } else {
        setData(null);
      }
      setLoading(true);
      setError(null);
      void refresh();
    }

    if (analysisDate) {
      return;
    }

    const timer = setInterval(() => {
      void refresh();
    }, POLL_INTERVAL_MS);

    return () => {
      clearInterval(timer);
    };
  }, [refresh, analysisDate, symbol]);

  return {
    data,
    loading,
    error,
    refresh,
  };
}
