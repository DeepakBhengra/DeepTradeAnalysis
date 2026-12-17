import { useMemo } from "react";
import { AnalysisDatePicker } from "../components/AnalysisDatePicker";
import { DayScanEntrySignalsTable } from "../components/DayScanEntrySignalsTable";
import { Deeppro5WatchProgress } from "../components/Deeppro5WatchProgress";
import { DayScanExitSignalsTable } from "../components/DayScanExitSignalsTable";
import { SimulationControls } from "../components/SimulationControls";
import { useDayScanSimulationContext } from "../context/DayScanSimulationContext";
import { SECTOR_WATCHLIST_SIZE } from "../data/sectorWatchlist";
import { useDayScanLiveRefresh } from "../hooks/useDayScanLiveRefresh";
import {
  DAY_SCAN_SIMULATION_VARIANT_OPTIONS,
  barMinutesForSimulationVariant,
  type DayScanSimulationVariant,
} from "../utils/dayScanSimulationVariant";
import {
  DAY_SCAN_LIVE_REFRESH_UNTIL_IST,
  shouldLiveRefreshDayScan,
  todayIstDateKey,
} from "../utils/istTime";
import { Deeppro1ProfitPctSelect } from "../components/Deeppro1ProfitPctSelect";
import { downloadDeeppro6DayReport } from "../utils/deeppro6DayReport";
import { Deeppro3LookbackSelect } from "../components/Deeppro3LookbackSelect";
import { DEEPPRO5_MINUTES, type Deeppro5Minutes } from "../utils/deeppro5Minutes";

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
  deeppro5Minutes: number,
): string {
  const barMinutes = barMinutesForSimulationVariant(variant);
  const liveNote = ` If the selected date is today, Start opens the latest candle before the current time, then waits for each next ${barMinutes}m candle until ${DAY_SCAN_LIVE_REFRESH_UNTIL_IST} IST.`;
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
  if (variant === "deeppro4") {
    return `Deeppro4 watches the live highest-bid and highest-offer book for 5 minutes across ${universe}. BUY when the stock touches more highest-offer points than highest-bid points, or when price is climbing, touches the highest offer, and the highest bid price and quantity are close to that offer (price within 0.20%, quantity within 25%). SELL is the opposite. If the two reads disagree, there is no order. Press Start at any time on today's date. Signals appear in Day Order Simulator and Samco as soon as the 5 minutes finish, and the shared profit % and stop-loss % close them. A past date has no stored order book, so it does not invent trades.`;
  }
  if (variant === "deeppro5") {
    const span = deeppro5Minutes * 3;
    return `Deeppro5 watches the live highest bid and highest offer from the moment Start is pressed, for three ${deeppro5Minutes}-minute candles (${span} minutes when Start lands on a candle open). BUY when most highest-bid touches stepped up and three green candles in a row each crossed the upper band or closed within 0.30% of it. SELL when most highest-offer touches stepped down and three red candles in a row each crossed the lower band or closed within 0.30% of it. If both sides qualify, there is no order. Signals go to Day Order Simulator and Samco, and the shared profit % and stop-loss % close them. A past date does not invent trades.`;
  }
  if (variant === "deeppro6") {
    const span = deeppro5Minutes * 3;
    return `Deeppro6 watches three ${deeppro5Minutes}-minute candles from the moment Start is pressed (${span} minutes when Start lands on a candle open). BUY when three candles in a row are green or red and each crossed the upper band by any amount, or its high closed within 0.30% of the upper band. SELL when three candles in a row are red or green and each crossed the lower band by any amount, or its low closed within 0.30% of the lower band. A larger cross is the stronger read. If both sides qualify, there is no order. When that window's entries go to Day Order Simulator and Samco, the next three candles start and the results refresh. A stock that has just triggered, buy or sell, is skipped through the next 15 minutes, so an entry at 09:40 does not fire again at 09:55. Profit % and stop-loss % keep closing every open trade. Download the day's XLS for every entry and exit time. A past date replays from 09:15 IST, one candle at a time. The first Start loads that day's candles.`;
  }
  if (variant === "deeppro3") {
    const windowLabel = deeppro3Lookback === 1 ? "1 minute" : `${deeppro3Lookback} minutes`;
    return `Deeppro3 watches the live highest-bid and highest-offer graphs for the last ${windowLabel}. BUY when stock-vs-after has more BID than OFFER, stock-vs-time is climbing with more BID than OFFER, and the last hour of 15-minute candles has more BB-upper proximity than BB-lower. SELL is the opposite. The suggestion is shown on the stock dashboard next to those two graphs. This replay does not invent bid or offer touches, so it does not open a Deeppro3 trade from candles.${liveNote}`;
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
    quantityInput,
    setQuantityInput,
    stopLossPctInput,
    setStopLossPctInput,
    stopLossError,
    profitPct,
    setProfitPct,
    profitPctSaving,
    sharedSyncNote,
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
    refreshSession,
    deeppro3Lookback,
    setDeeppro3Lookback,
    deeppro5Minutes,
    setDeeppro5Minutes,
  } = useDayScanSimulationContext();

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
    hasStarted:
      hasStarted &&
      ruleVariant !== "deeppro4" &&
      ruleVariant !== "deeppro5" &&
      ruleVariant !== "deeppro6",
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
            {(ruleVariant === "deeppro5" || ruleVariant === "deeppro6") && (
              <label
                className="flex flex-col gap-1 text-xs text-kite-muted"
                htmlFor="dayscan-sim-deeppro5-minutes"
              >
                Candle
                <select
                  id="dayscan-sim-deeppro5-minutes"
                  value={deeppro5Minutes}
                  disabled={busy}
                  onChange={(event) =>
                    setDeeppro5Minutes(Number(event.target.value) as Deeppro5Minutes)
                  }
                  className="rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-xs text-kite-text focus:border-kite-orange focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {DEEPPRO5_MINUTES.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes} min
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label
              className="flex flex-col gap-1 text-xs text-kite-muted"
              htmlFor="dayscan-sim-stop-loss"
            >
              Stop-loss % (blank/0 = off)
              <input
                id="dayscan-sim-stop-loss"
                type="number"
                min={0}
                step={0.1}
                inputMode="decimal"
                value={stopLossPctInput}
                placeholder="off"
                onChange={(event) => setStopLossPctInput(event.target.value)}
                className="w-36 rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-xs text-kite-text focus:border-kite-orange focus:outline-none"
              />
            </label>
            <label
              className="flex flex-col gap-1 text-xs text-kite-muted"
              htmlFor="dayscan-sim-quantity"
            >
              Quantity
              <input
                id="dayscan-sim-quantity"
                type="number"
                min={1}
                max={10000}
                step={1}
                inputMode="numeric"
                value={quantityInput}
                onChange={(event) => setQuantityInput(event.target.value)}
                className="w-24 rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-xs text-kite-text focus:border-kite-orange focus:outline-none"
              />
            </label>
            <Deeppro1ProfitPctSelect
              id="dayscan-sim-profit-pct"
              value={profitPct}
              disabled={profitPctSaving}
              onChange={(next) => {
                void setProfitPct(next);
              }}
            />
            <SimulationControls
              status={status}
              sessionIndex={sessionIndex}
              sessionCandleCount={
                ruleVariant === "deeppro4" ||
                ruleVariant === "deeppro5" ||
                (ruleVariant === "deeppro6" && analysisDate === todayIstDateKey())
                  ? 0
                  : sessionCandleCount
              }
              simulatedTimeIst={simulatedTimeIst}
              loading={loading}
              startAtLatest={
                ruleVariant === "deeppro4" ||
                ruleVariant === "deeppro5" ||
                ruleVariant === "deeppro6"
                  ? false
                  : shouldLiveRefreshDayScan(analysisDate)
              }
              idleHint={
                ruleVariant === "deeppro4"
                  ? "Deeppro4 · press Start to watch the sector list for 5 minutes"
                  : ruleVariant === "deeppro5"
                    ? `Deeppro5 · press Start to watch three ${deeppro5Minutes}m candles`
                    : ruleVariant === "deeppro6" && analysisDate !== todayIstDateKey()
                      ? "Deeppro6 · press Start to replay this date from 09:15 IST"
                      : ruleVariant === "deeppro6"
                        ? `Deeppro6 · press Start. Each three ${deeppro5Minutes}m candles restarts the next three`
                        : undefined
              }
              progressLabel={
                ruleVariant === "deeppro4"
                  ? data?.deeppro4?.note
                  : ruleVariant === "deeppro5"
                    ? data?.deeppro5?.note
                    : ruleVariant === "deeppro6" && analysisDate === todayIstDateKey()
                      ? data?.deeppro6?.note
                      : undefined
              }
              onStart={start}
              onPause={pause}
              onStop={stop}
              onRefresh={refreshSession}
            />
          </div>
          <p className="m-0 mt-2 text-xs text-kite-muted">
            {descriptionForVariant(ruleVariant, profitPct, deeppro3Lookback, deeppro5Minutes)}
          </p>
          <p className="m-0 mt-1 text-[11px] text-kite-muted">
            Only entries with price in ₹{entryPriceMin}–₹{entryPriceMax} are shown.
            Day Order Simulator and Samco Trading use this same date, rule, entry range,
            profit %, stop-loss
            {stopLossPctInput.trim() === "" || stopLossPctInput.trim() === "0"
              ? " (off)"
              : ` (${stopLossPctInput}%)`}
            , and quantity ({quantityInput || "—"}). A change here updates the other two.
            {filteredOutEntryCount > 0
              ? ` ${filteredOutEntryCount} entry signal(s) outside the range are hidden.`
              : ""}
          </p>
          {stopLossError && (
            <p className="m-0 mt-1 text-[11px] text-kite-red">{stopLossError}</p>
          )}
          {sharedSyncNote && (
            <p className="m-0 mt-1 text-[11px] text-kite-muted">{sharedSyncNote}</p>
          )}
        </section>

        {isInitialLoad && (
          <section className="border border-kite-border bg-kite-surface p-3 text-xs text-kite-muted">
            {ruleVariant === "deeppro4"
              ? `Starting the 5-minute Deeppro4 watch for ${analysisDate}…`
              : ruleVariant === "deeppro5"
                ? `Starting the Deeppro5 ${deeppro5Minutes}m watch for ${analysisDate}…`
                : ruleVariant === "deeppro6" && analysisDate === todayIstDateKey()
                  ? `Starting the Deeppro6 ${deeppro5Minutes}m watch for ${analysisDate}…`
                  : ruleVariant === "deeppro6"
                    ? `Loading ${deeppro5Minutes}m candles for ${analysisDate} from 09:15 IST…`
                    : `Loading watchlist candles for ${analysisDate}… (${SECTOR_WATCHLIST_SIZE} symbols)`}
          </section>
        )}

        {isTickUpdate && !isInitialLoad && (
          <section className="border border-kite-border bg-kite-surface p-3 text-xs text-kite-muted">
            {status === "waiting"
              ? `Checking for the next ${barMinutesForSimulationVariant(ruleVariant)}m candle…`
              : "Advancing to next candle…"}
          </section>
        )}

        {ruleVariant === "deeppro5" && data?.deeppro5 && (
          <Deeppro5WatchProgress status={data.deeppro5} />
        )}
        {ruleVariant === "deeppro6" && data?.deeppro6 && (
          <Deeppro5WatchProgress status={data.deeppro6} />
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

        {ruleVariant === "deeppro6" && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!data || data.entries.length === 0}
              onClick={() => {
                if (!data) {
                  return;
                }
                downloadDeeppro6DayReport({
                  trades: data.entries,
                  settings: {
                    date: data.date,
                    minutes: deeppro5Minutes,
                    profitPct,
                    stopLossPct: stopLossPctInput.trim() === "" ? "off" : stopLossPctInput,
                  },
                });
              }}
              className="cursor-pointer rounded-sm border border-kite-border bg-kite-bg px-2 py-1 text-[11px] font-medium text-kite-text disabled:cursor-not-allowed disabled:opacity-50"
            >
              Download day's XLS
            </button>
            <p className="m-0 text-[11px] text-kite-muted">
              One sheet for this date, with the time of every entry and exit.
            </p>
          </div>
        )}

        <DayScanEntrySignalsTable
          entries={data?.entries ?? []}
          simulatedTimeIst={simulatedTimeIst}
          emptyNote={
            ruleVariant === "deeppro5"
              ? ` Press Start to watch three ${deeppro5Minutes}m candles from now. A past date does not invent trades.`
              : ruleVariant === "deeppro6" && analysisDate !== todayIstDateKey()
                ? ` Press Start to replay this date from 09:15 IST. Each three ${deeppro5Minutes}m candles is a window.`
                : ruleVariant === "deeppro6"
                ? ` Press Start to watch three ${deeppro5Minutes}m candles from now. Each finished window starts the next three.`
                : ruleVariant === "deeppro4"
                ? " Press Start to watch the sector list for 5 minutes from now. A past date does not invent trades."
                : undefined
          }
        />
        <DayScanExitSignalsTable
          exits={data?.exits ?? []}
          simulatedTimeIst={simulatedTimeIst}
        />
      </main>
    </div>
  );
}
