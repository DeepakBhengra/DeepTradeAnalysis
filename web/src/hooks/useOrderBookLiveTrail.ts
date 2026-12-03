import { useEffect, useRef, useState } from "react";

import type {
  OrderBookRecordInterval,
  OrderBookRecordingSample,
  OrderBookSnapshot,
} from "../types/orderBook";
import {
  ORDER_BOOK_RECORD_DURATION_MS,
  buildOrderBookRecordingSample,
  orderBookSampleTrailKey,
  orderBookTrailAppendKey,
  trimOrderBookLiveTrail,
} from "../utils/orderBookRecording";
import {
  loadOrderBookSession,
  patchOrderBookSession,
  samplesBelongToSymbol,
} from "../utils/orderBookSessionCache";

function lastTrailKey(samples: OrderBookRecordingSample[]): string | null {
  const last = samples[samples.length - 1];
  return last ? orderBookSampleTrailKey(last) : null;
}

/**
 * Always-on rolling trail for the live graph. Appends about once a second while
 * Kite snapshots arrive, independent of Start/Stop recording. Caps at 30 ticks.
 */
export function useOrderBookLiveTrail(
  snapshot: OrderBookSnapshot | null,
  interval: OrderBookRecordInterval,
  symbol: string | null,
): OrderBookRecordingSample[] {
  const [samples, setSamples] = useState<OrderBookRecordingSample[]>(
    () => loadOrderBookSession(symbol).liveSamples,
  );
  const intervalRef = useRef(interval);
  const lastAppendKeyRef = useRef<string | null>(lastTrailKey(samples));
  intervalRef.current = interval;

  useEffect(() => {
    const cached = loadOrderBookSession(symbol).liveSamples;
    lastAppendKeyRef.current = lastTrailKey(cached);
    setSamples(cached);
  }, [symbol]);

  useEffect(() => {
    setSamples((prev) =>
      trimOrderBookLiveTrail(prev, ORDER_BOOK_RECORD_DURATION_MS[interval]),
    );
  }, [interval]);

  useEffect(() => {
    if (!snapshot || !symbol) {
      return;
    }

    const now = Date.now();
    const key = orderBookTrailAppendKey(snapshot, now);
    if (lastAppendKeyRef.current === key) {
      return;
    }
    lastAppendKeyRef.current = key;

    const sample = buildOrderBookRecordingSample(
      snapshot,
      intervalRef.current,
      new Date(now),
    );
    setSamples((prev) =>
      trimOrderBookLiveTrail(
        [...prev, sample],
        ORDER_BOOK_RECORD_DURATION_MS[intervalRef.current],
        now,
      ),
    );
  }, [snapshot, symbol]);

  useEffect(() => {
    if (!symbol || !samplesBelongToSymbol(samples, symbol)) {
      return;
    }
    patchOrderBookSession(symbol, { liveSamples: samples });
  }, [symbol, samples]);

  return samples;
}
