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
  orderBookChangeFingerprint,
} from "../utils/orderBookRecording";

export function useOrderBookFiveMinTrail(
  snapshot: OrderBookSnapshot | null,
  symbol: string | null,
): {
  samples: OrderBookRecordingSample[];
  analysis: FiveMinOrderBookAnalysis;
  download: () => void;
} {
  const [samples, setSamples] = useState<OrderBookRecordingSample[]>([]);
  const lastAppendKeyRef = useRef<string | null>(null);

  useEffect(() => {
    lastAppendKeyRef.current = null;
    setSamples([]);
  }, [symbol]);

  useEffect(() => {
    if (!snapshot || !symbol) {
      return;
    }

    const now = Date.now();
    const key = `${orderBookChangeFingerprint(snapshot)}@${Math.floor(now / 1000)}`;
    if (lastAppendKeyRef.current === key) {
      return;
    }
    lastAppendKeyRef.current = key;

    const sample = buildOrderBookRecordingSample(snapshot, "5m", new Date(now));
    setSamples((prev) => trimFiveMinuteSamples([...prev, sample], now));
  }, [snapshot, symbol]);

  const analysis = analyzeFiveMinuteOrderBook(samples);
  const download = () => {
    downloadFiveMinAnalysisXls(analysis);
  };

  return { samples, analysis, download };
}
