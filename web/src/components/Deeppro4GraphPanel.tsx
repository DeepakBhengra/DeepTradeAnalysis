import { useMemo } from "react";

import type { OrderBookRecordingSample } from "../types/orderBook";
import { suggestDeeppro4FromSamples } from "../utils/deeppro4Suggestion";

export function Deeppro4GraphPanel({
  samples,
  nowMs,
}: {
  samples: OrderBookRecordingSample[];
  nowMs?: number;
}) {
  const suggestion = useMemo(
    () => suggestDeeppro4FromSamples(samples, nowMs ?? Date.now()),
    [samples, nowMs],
  );
  const sideClass =
    suggestion.side === "BUY"
      ? "text-kite-green"
      : suggestion.side === "SELL"
        ? "text-kite-red"
        : "text-kite-text";
  const path = suggestion.climbing ? "climbing" : suggestion.falling ? "falling" : "flat";

  return (
    <div className="mb-2 border border-kite-border bg-kite-bg p-2">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-[10px] font-medium uppercase tracking-wide text-kite-muted">
          Deeppro4 · 5 min
        </span>
        <span className={`text-sm font-semibold ${sideClass}`}>
          {suggestion.side ?? "Watching"}
        </span>
      </div>
      <p className="m-0 mt-1 text-[11px] text-kite-muted">{suggestion.status}</p>
      <p className="m-0 mt-1 text-[11px] tabular-nums text-kite-text">
        offer touches {suggestion.offerTouches} / bid touches {suggestion.bidTouches}
        {" · "}
        price {path}
        {" · "}
        bid close to offer {suggestion.bookClose ? "yes" : "no"}
      </p>
    </div>
  );
}
