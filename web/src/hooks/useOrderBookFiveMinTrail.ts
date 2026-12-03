import { useEffect, useRef, useState } from "react";

import type { OrderBookRecordingSample, OrderBookSnapshot } from "../types/orderBook";
import {
  analyzeFiveMinuteOrderBook,
  downloadFiveMinAnalysisXls,
  trimFiveMinuteSamples,
  type FiveMinOrderBookAnalysis,
} from "../utils/orderBookFiveMinAnalysis";
import {
  buildOrderBookRecordingSample,
  orderBookSampleTrailKey,
  orderBookTrailAppendKey,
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

export function useOrderBookFiveMinTrail(
  snapshot: OrderBookSnapshot | null,
  symbol: string | null,
): {
  samples: OrderBookRecordingSample[];
  analysis: FiveMinOrderBookAnalysis;
  download: () => void;
} {
  const [samples, setSamples] = useState<OrderBookRecordingSample[]>(
    () => loadOrderBookSession(symbol).fiveMinSamples,
  );
  const lastAppendKeyRef = useRef<string | null>(lastTrailKey(samples));

  useEffect(() => {
    const cached = loadOrderBookSession(symbol).fiveMinSamples;
    lastAppendKeyRef.current = lastTrailKey(cached);
    setSamples(cached);
  }, [symbol]);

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

    const sample = buildOrderBookRecordingSample(snapshot, "5m", new Date(now));
    setSamples((prev) => trimFiveMinuteSamples([...prev, sample], now));
  }, [snapshot, symbol]);

  useEffect(() => {
    if (!symbol || !samplesBelongToSymbol(samples, symbol)) {
      return;
    }
    patchOrderBookSession(symbol, { fiveMinSamples: samples });
  }, [symbol, samples]);

  const analysis = analyzeFiveMinuteOrderBook(samples);
  const download = () => {
    downloadFiveMinAnalysisXls(analysis);
  };

  return { samples, analysis, download };
}
