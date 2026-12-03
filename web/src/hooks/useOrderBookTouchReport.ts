import { useCallback, useEffect, useState } from "react";

import type { OrderBookSnapshot, OrderBookTouchEvent } from "../types/orderBook";
import {
  loadOrderBookSession,
  patchOrderBookSession,
  snapshotBelongsToSymbol,
} from "../utils/orderBookSessionCache";
import {
  downloadOrderBookTouchReportXls,
  reduceOrderBookTouchReport,
} from "../utils/orderBookTouchReport";

export function useOrderBookTouchReport(
  snapshot: OrderBookSnapshot | null,
  symbol: string | null,
): {
  events: OrderBookTouchEvent[];
  download: () => void;
} {
  const [state, setState] = useState(() => loadOrderBookSession(symbol).touchState);

  useEffect(() => {
    setState(loadOrderBookSession(symbol).touchState);
  }, [symbol]);

  useEffect(() => {
    if (!snapshot || !symbol) {
      return;
    }
    setState((prev) => reduceOrderBookTouchReport(prev, snapshot, new Date()));
  }, [snapshot, symbol]);

  useEffect(() => {
    if (!symbol || !snapshotBelongsToSymbol(snapshot, symbol)) {
      return;
    }
    patchOrderBookSession(symbol, { touchState: state });
  }, [symbol, snapshot, state]);

  const download = useCallback(() => {
    downloadOrderBookTouchReportXls(state.events);
  }, [state.events]);

  return { events: state.events, download };
}
