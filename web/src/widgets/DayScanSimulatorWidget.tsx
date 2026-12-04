import { useMemo } from "react";
import { AnalysisDatePicker } from "../components/AnalysisDatePicker";
import { DayScanEntrySignalsTable } from "../components/DayScanEntrySignalsTable";
import { DayScanExitSignalsTable } from "../components/DayScanExitSignalsTable";
import { SimulationControls } from "../components/SimulationControls";
import { useDayScanSimulationContext } from "../context/DayScanSimulationContext";
import { SECTOR_WATCHLIST_SIZE } from "../data/sectorWatchlist";
import { useDayScanLiveRefresh } from "../hooks/useDayScanLiveRefresh";
import { useSamcoProfitPct } from "../hooks/useSamcoProfitPct";
import {
  DAY_SCAN_SIMULATION_VARIANT_OPTIONS,
  barMinutesForSimulationVariant,
  type DayScanSimulationVariant,
} from "../utils/dayScanSimulationVariant";
import { DAY_SCAN_LIVE_REFRESH_UNTIL_IST } from "../utils/istTime";
import { Deeppro1ProfitPctSelect } from "../components/Deeppro1ProfitPctSelect";
import { Deeppro3LookbackSelect } from "../components/Deeppro3LookbackSelect";

/** Auto-refresh interval for Day Scan Simulator when date is IST today (15m variants). */
export const DAY_SCAN_SIMULATOR_LIVE_REFRESH_MS = 15 * 60 * 1000;
export const DAY_SCAN_SIMULATOR_LIVE_REFRESH_5M_MS = 5 * 60 * 1000;

interface DayScanSimulatorWidgetProps {
  isActive: boolean;
}

function descriptionForVariant(
  variant: DayScanSimulationVariant,
  profitPct: number,
  deeppro3Lookback: number,
): string {
  const barMinutes = barMinutesForSimulationVariant(variant);
  const liveNote = ` If the selected date is today, after Start the simulator keeps waiting for each next ${barMinutes}m candle (re-scanning around candle close) until ${DAY_SCAN_LIVE_REFRESH_UNTIL_IST} IST.`;
  const universe = `${SECTOR_WATCHLIST_SIZE} sector stocks`;
  if (variant === "all") {
    return `Replay Deepak, Deepak-2, and Watch Party signals across ${universe} from 09:15–15:00 IST (10s per 15m candle). First Start loads market data (~1–2 min); later candles advance quickly from cache.${liveNote}`;
  }
  if (
    variant === "rulePnb" ||
    variant === "ruleSunpharma" ||
    variant === "ruleLtm" ||
    variant === "ruleIcicigi" ||
    variant === "ruleTechm" ||
    variant === "ruleTvsmotor" ||
    variant === "rulePolicybzr"
  ) {
    return `Replay ${DAY_SCAN_SIMULATION_VARIANT_OPTIONS.find((option) => option.value === variant)?.label ?? variant} signals for its locked symbol from 09:15–15:00 IST (10s per 15m candle). First Start loads market data; later candles advance from cache.${liveNote}`;
  }
  if (variant === "deeppro1") {
    return `Replay Deeppro1 SMI black↔red crosses until 11:45 IST (exits: ${profitPct}% target / 0.3%→breakeven / opposite flip / 15:00 force) across ${universe} from 09:15–15:00 IST (10s per 15m candle). First Start loads market data (~1–2 min); later candles advance quickly from cache.${liveNote}`;
  }
  if (variant === "deeppro2") {
    return `Replay Deeppro2 — same SMI cross logic as Deeppro1 on 5-minute candles until 11:45 IST (exits: ${profitPct}% target / 0.3%→breakeven / opposite flip / 15:00 force) across ${universe} from 09:15–15:00 IST (10s per 5m candle). First Start loads market data (~1–2 min); later candles advance quickly from cache.${liveNote}`;
  }
  if (variant === "deeppro3") {
    const windowLabel = deeppro3Lookback === 1 ? "1 minute" : `${deeppro3Lookback} minutes`;
    return `Replay Deeppro3 across ${universe} on 1-minute candles from 09:15–15:00 IST (10s per minute). The window selector uses the last ${windowLabel} ending at the simulator's current minute. BUY when that window has more BID touches than OFFER touches, more BB-upper proximity than BB-lower, and price is rising. SELL is the opposite. A 1-minute window reads that single candle (wick for BID/OFFER, close versus open for rise/fall). One position at a time. Exits: ${profitPct}% target / 0.3%→breakeven / 15:00 force. First Start loads 1-minute market data; later minutes advance from cache.${liveNote}`;
  }
  const label =
    DAY_SCAN_SIMULATION_VARIANT_OPTIONS.find((option) => option.value === variant)
      ?.label ?? variant;
  return `Replay ${label} signals across ${universe} from 09:15–15:00 IST (10s per 15m candle). First Start loads market data (~1–2 min); later candles advance quickly from cache.${liveNote}`;
}

export function DayScanSimulatorWidget({ isActive }: DayScanSimulatorWidgetProps) {
  const {
    analysisDate,
    setAnalysisDate,
    ruleVariant,
    setRuleVariant,
    entryPriceMinInput,
    entryPriceMaxInput,
    setEntryPriceMinInput,
    setEntryPriceMaxInput,
    entryPriceMin,
    entryPriceMax,
    filteredOutEntryCount,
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
    deeppro3Lookback,
    setDeeppro3Lookback,
  } = useDayScanSimulationContext();

  const {
    profitPct,
    setProfitPct,
    saving: profitPctSaving,
  } = useSamcoProfitPct(isActive);

  const hasStarted = useMemo(
    () =>
      status === "playing" ||
      status === "paused" ||
      status === "waiting" ||
      status === "complete" ||
      status === "loading" ||
      data != null,
    [status, data],
  );

  useDayScanLiveRefresh({
    date: analysisDate,
    hasStarted,
    loading,
    isActive,
    run: () => {
      reloadLatest();
    },
    intervalMs:
      barMinutesForSimulationVariant(ruleVariant) === 1
        ? 60_000
        : barMinutesForSimulationVariant(ruleVariant) === 5
          ? DAY_SCAN_SIMULATOR_LIVE_REFRESH_5M_MS
          : DAY_SCAN_SIMULATOR_LIVE_REFRESH_MS,
  });

  const isInitialLoad = loading && status === "loading";
  const isTickUpdate =
    loading &&
    (status === "playing" ||
      status === "paused" ||
      status === "waiting" ||
      status === "complete");
  const busy =
    status === "playing" ||
    status === "waiting" ||
    status === "loading" ||
    loading;

  return (
    <div hidden={!isActive}>
      <main className="mx-auto flex max-w-6xl flex-col gap-3 p-3">
        <section className="border border-kite-border bg-kite-surface p-3">
          <div className="flex flex-wrap items-end gap-3">
            <AnalysisDatePicker
              analysisDate={analysisDate}
              onChange={(date) => {
                if (date) {
                  setAnalysisDate(date);
                }
              }}
              showTodayButton={false}
            />
            <label
              className="flex flex-col gap-1 text-xs text-kite-muted"
              htmlFor="dayscan-sim-rule-variant"
            >
              Rule variant
              <select
                id="dayscan-sim-rule-variant"
                value={ruleVariant}
                disabled={busy}
                onChange={(event) =>
                  setRuleVariant(event.target.value as DayScanSimulationVariant)
                }
                className="min-w-[220px] rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-xs text-kite-text focus:border-kite-orange focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                {DAY_SCAN_SIMULATION_VARIANT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label
              className="flex flex-col gap-1 text-xs text-kite-muted"
              htmlFor="dayscan-sim-entry-price-min"
            >
              Entry min ₹
              <input
                id="dayscan-sim-entry-price-min"
                type="number"
                min={0}
                step="0.01"
                value={entryPriceMinInput}
                disabled={busy}
                onChange={(event) => setEntryPriceMinInput(event.target.value)}
                className="w-28 rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-xs text-kite-text focus:border-kite-orange focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              />
            </label>
            <label
              className="flex flex-col gap-1 text-xs text-kite-muted"
              htmlFor="dayscan-sim-entry-price-max"
            >
              Entry max ₹
              <input
                id="dayscan-sim-entry-price-max"
                type="number"
                min={0}
                step="0.01"
                value={entryPriceMaxInput}
                disabled={busy}
                onChange={(event) => setEntryPriceMaxInput(event.target.value)}
                className="w-28 rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-xs text-kite-text focus:border-kite-orange focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              />
            </label>
            {ruleVariant === "deeppro3" && (
              <Deeppro3LookbackSelect
                id="dayscan-sim-deeppro3-window"
                value={deeppro3Lookback}
                disabled={busy}
                onChange={setDeeppro3Lookback}
              />
            )}
            <Deeppro1ProfitPctSelect
              id="dayscan-sim-profit-pct"
              value={profitPct}
              disabled={busy || profitPctSaving}
              onChange={(next) => {
                void setProfitPct(next);
              }}
            />
            <SimulationControls
              status={status}
              sessionIndex={sessionIndex}
              sessionCandleCount={sessionCandleCount}
              simulatedTimeIst={simulatedTimeIst}
              loading={loading}
              onStart={start}
              onPause={pause}
              onStop={stop}
            />
          </div>
          <p className="m-0 mt-2 text-xs text-kite-muted">
            {descriptionForVariant(ruleVariant, profitPct, deeppro3Lookback)}
          </p>
          <p className="m-0 mt-1 text-[11px] text-kite-muted">
            Only entries with price in ₹{entryPriceMin}–₹{entryPriceMax} are shown and
            passed to Day Order Simulator
            {filteredOutEntryCount > 0
              ? ` · ${filteredOutEntryCount} entry signal(s) outside range hidden`
              : ""}
            . Profit % is the Deeppro1/Deeppro2/Deeppro3 mid-price target (shared Samco setting).
          </p>
        </section>

        {isInitialLoad && (
          <section className="border border-kite-border bg-kite-surface p-3 text-xs text-kite-muted">
            Loading watchlist candles for {analysisDate}… ({SECTOR_WATCHLIST_SIZE} symbols)
          </section>
        )}

        {isTickUpdate && !isInitialLoad && (
          <section className="border border-kite-border bg-kite-surface p-3 text-xs text-kite-muted">
            {status === "waiting"
              ? `Checking for the next ${barMinutesForSimulationVariant(ruleVariant)}m candle…`
              : "Advancing to next candle…"}
          </section>
        )}

        {error && (
          <section className="border border-kite-red/30 bg-kite-surface p-3 text-xs text-kite-red">
            {error}
          </section>
        )}

        {data && (
          <section className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
            <p className="m-0 text-kite-muted">
              Entries: <span className="text-kite-text">{data.summary.entryCount}</span>
            </p>
            <p className="m-0 text-kite-muted">
              Exits: <span className="text-kite-text">{data.summary.exitCount}</span>
            </p>
            <p className="m-0 text-kite-muted">
              Open: <span className="text-kite-text">{data.summary.openPositions}</span>
            </p>
            <p className="m-0 text-kite-muted">
              Target exits: <span className="text-kite-text">{data.summary.targetsHit}</span>
            </p>
            <p className="m-0 text-kite-muted">
              Stop losses: <span className="text-kite-text">{data.summary.stopsHit}</span>
            </p>
            <p className="m-0 text-kite-muted">
              BUY / SELL:{" "}
              <span className="text-kite-text">
                {data.summary.buyCount} / {data.summary.sellCount}
              </span>
            </p>
          </section>
        )}

        <DayScanEntrySignalsTable
          entries={data?.entries ?? []}
          simulatedTimeIst={simulatedTimeIst}
        />
        <DayScanExitSignalsTable
          exits={data?.exits ?? []}
          simulatedTimeIst={simulatedTimeIst}
        />
      </main>
    </div>
  );
}
