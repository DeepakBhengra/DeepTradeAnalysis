interface Deeppro5WatchProgressStatus {
  phase: "idle" | "collecting" | "signaled" | "historical";
  elapsedMs: number;
  windowMs: number;
  symbolCount: number;
  sampledSymbols: number;
  symbols: string[];
  sampledNames: string[];
  readingSymbols: string[];
  activity: "quotes" | "candles" | "watching";
  note: string;
}

function percent(done: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

export function Deeppro5WatchProgress({
  status,
}: {
  status: Deeppro5WatchProgressStatus;
}) {
  if (status.phase === "idle" || status.phase === "historical") {
    return (
      <section className="border border-kite-border bg-kite-surface p-3">
        <p className="m-0 text-xs text-kite-text">{status.note}</p>
      </section>
    );
  }

  const symbols = status.symbols ?? [];
  const readingSymbols = status.readingSymbols ?? [];
  const sampledNames = status.sampledNames ?? [];
  const timePct = percent(status.elapsedMs, status.windowMs);
  const stockPct = percent(status.sampledSymbols, status.symbolCount);
  const reading = new Set(readingSymbols);
  const sampled = new Set(sampledNames);
  const activityLabel =
    status.activity === "quotes"
      ? "Reading quotes"
      : status.activity === "candles"
        ? "Reading candles"
        : "Watching quotes";
  const readingLabel =
    readingSymbols.length > 0
      ? `${activityLabel}: ${readingSymbols.join(", ")}`
      : `${activityLabel} · ${status.sampledSymbols} of ${status.symbolCount} stocks have a quote`;

  return (
    <section className="border border-kite-border bg-kite-surface p-3">
      <p className="m-0 text-xs text-kite-text">{status.note}</p>
      <div className="mt-2 flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-[11px] text-kite-muted">
          Time {timePct}%
          <span className="block h-1.5 overflow-hidden rounded-full bg-kite-bg">
            <span
              className="block h-full bg-kite-orange"
              style={{ width: `${timePct}%` }}
            />
          </span>
        </label>
        <label className="flex flex-col gap-1 text-[11px] text-kite-muted">
          Stocks with a quote {status.sampledSymbols}/{status.symbolCount}
          <span className="block h-1.5 overflow-hidden rounded-full bg-kite-bg">
            <span
              className="block h-full bg-kite-green"
              style={{ width: `${stockPct}%` }}
            />
          </span>
        </label>
      </div>
      <p className="m-0 mt-2 text-[11px] text-kite-orange">{readingLabel}</p>
      {symbols.length > 0 && (
        <ul className="m-0 mt-2 flex list-none flex-wrap gap-1 p-0">
          {symbols.map((symbol) => {
            const isReading = reading.has(symbol);
            const hasQuote = sampled.has(symbol);
            const tone = isReading
              ? "border-kite-orange text-kite-orange"
              : hasQuote
                ? "border-kite-border text-kite-text"
                : "border-kite-border text-kite-muted";
            return (
              <li
                key={symbol}
                className={`rounded-sm border px-1.5 py-0.5 text-[10px] ${tone}`}
              >
                {symbol}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
