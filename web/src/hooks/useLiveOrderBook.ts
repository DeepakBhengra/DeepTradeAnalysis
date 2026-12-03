import { useCallback, useEffect, useRef, useState } from "react";

import { fetchLiveOrderBook } from "../api/client";
import type { OrderBookSnapshot } from "../types/orderBook";
import {
  buildDemoOrderBookSnapshot,
  isLiveGraphDemoEnabled,
} from "../utils/orderBookLiveDemo";
import { ORDER_BOOK_RECORD_POLL_MS } from "../utils/orderBookRecording";
import {
  loadOrderBookSession,
  patchOrderBookSession,
  snapshotBelongsToSymbol,
} from "../utils/orderBookSessionCache";

function pageIsHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

export function useLiveOrderBook(symbol: string | null, enabled: boolean) {
  const [data, setData] = useState<OrderBookSnapshot | null>(
    () => loadOrderBookSession(symbol).snapshot,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const dataRef = useRef(data);
  dataRef.current = data;

  const refresh = useCallback(async () => {
    if (!symbol || !enabled) {
      return;
    }

    const requestId = ++requestIdRef.current;

    try {
      const snapshot = await fetchLiveOrderBook(symbol);
      if (requestId !== requestIdRef.current) {
        return;
      }
      setData(snapshot);
      setError(null);
    } catch (err) {
      if (requestId !== requestIdRef.current) {
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [symbol, enabled]);

  useEffect(() => {
    setData(loadOrderBookSession(symbol).snapshot);
    setError(null);
  }, [symbol]);

  useEffect(() => {
    if (symbol && data && snapshotBelongsToSymbol(data, symbol)) {
      patchOrderBookSession(symbol, { snapshot: data });
    }
  }, [symbol, data]);

  useEffect(() => {
    if (!symbol || !enabled) {
      setLoading(false);
      return;
    }

    if (isLiveGraphDemoEnabled()) {
      let tick = 0;
      const emit = () => {
        if (pageIsHidden()) {
          return;
        }
        tick += 1;
        setData(buildDemoOrderBookSnapshot(symbol, tick));
        setError(null);
        setLoading(false);
      };
      emit();
      const timer = window.setInterval(emit, ORDER_BOOK_RECORD_POLL_MS);
      const onVisibility = () => {
        if (document.visibilityState === "visible") {
          emit();
        }
      };
      document.addEventListener("visibilitychange", onVisibility);
      return () => {
        requestIdRef.current += 1;
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", onVisibility);
      };
    }

    if (!dataRef.current) {
      setLoading(true);
    }
    void refresh();
    const timer = window.setInterval(() => {
      if (pageIsHidden()) {
        return;
      }
      void refresh();
    }, ORDER_BOOK_RECORD_POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      requestIdRef.current += 1;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [symbol, enabled, refresh]);

  return { data, loading, error, refresh };
}
