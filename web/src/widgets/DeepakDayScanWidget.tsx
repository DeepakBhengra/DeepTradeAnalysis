import { useEffect, useMemo, useRef, useState } from "react";

import { useApplyRefreshTrigger } from "../hooks/useApplyRefreshTrigger";
import { DayScanProgressBanner } from "../components/DayScanProgressBanner";
import { Deeppro5WatchProgress } from "../components/Deeppro5WatchProgress";
import { DayScanRunControls } from "../components/DayScanRunControls";
import { DeepakRulesPanel } from "../components/DeepakRulesPanel";
import { SectorBacktestResultsTable } from "../components/SectorBacktestResultsTable";
import { SectorWatchlistPreview } from "../components/SectorWatchlistPreview";
import { SECTOR_WATCHLIST_SIZE } from "../data/sectorWatchlist";
import { useDayScanLiveRefresh } from "../hooks/useDayScanLiveRefresh";
import { useSamcoProfitPct } from "../hooks/useSamcoProfitPct";
import {
  DAY_SCAN_RULE_VARIANT_LABEL,
  isDayScanRuleVariant,
  useVariantDayScan,
  type DayScanRuleVariant,
  type VariantDayScanPayload,
} from "../hooks/useVariantDayScan";
import {
  DEFAULT_DAY_SCAN_ENTRY_PRICE_MAX,
  DEFAULT_DAY_SCAN_ENTRY_PRICE_MIN,
  filterDayScanPayloadByEntryPrice,
  parseDayScanEntryPriceInput,
} from "../utils/dayScanEntryPriceFilter";
import {
  FAVOURABLE_RULE_LABEL,
  FAVOURABLE_RULE_SYMBOL,
  isFavourableSymbolRuleVariant,
} from "../utils/favourableSymbolRule";
import {
  useDeeppro3Lookback,
  type Deeppro3LookbackMinutes,
} from "../utils/deeppro3Lookback";
import {
  useDeeppro5Minutes,
  type Deeppro5Minutes,
} from "../utils/deeppro5Minutes";
import { useDayScanSimulationContext } from "../context/DayScanSimulationContext";
import { fetchDeeppro5DayScan, fetchDeeppro6DayScan } from "../api/client";
import { downloadDeeppro6DayReport } from "../utils/deeppro6DayReport";
import { DAY_SCAN_LIVE_REFRESH_UNTIL_IST, todayIstDateKey } from "../utils/istTime";
import { readLocalStorage, writeLocalStorage } from "../utils/safeStorage";

const VARIANT_STORAGE_KEY = "deepak-dayscan-variant";
const ENTRY_MIN_STORAGE_KEY = "deepak-dayscan-entry-price-min";
const ENTRY_MAX_STORAGE_KEY = "deepak-dayscan-entry-price-max";

const CSV_PREFIX: Record<DayScanRuleVariant, string> = {
  deepak: "deepak-day-scan",
  deepak2: "deepak-2-day-scan",
  deepak3: "deepak-3-day-scan",
  watchParty: "deepak-watch-party-day-scan",
  deeppro: "deeppro-day-scan",
  deeppro1: "deeppro1-day-scan",
  deeppro2: "deeppro2-day-scan",
  deeppro3: "deeppro3-day-scan",
  deeppro4: "deeppro4-day-scan",
  deeppro5: "deeppro5-day-scan",
  deeppro6: "deeppro6-day-scan",
  rulePnb: "rule-pnb-day-scan",
  ruleSunpharma: "rule-sunpharma-day-scan",
  ruleLtm: "rule-ltm-day-scan",
  ruleIcicigi: "rule-icicigi-day-scan",
  ruleTechm: "rule-techm-day-scan",
  ruleTvsmotor: "rule-tvsmotor-day-scan",
  rulePolicybzr: "rule-policybzr-day-scan",
};

function readStoredVariant(): DayScanRuleVariant {
  const stored = readLocalStorage(VARIANT_STORAGE_KEY);
  return isDayScanRuleVariant(stored) ? stored : "deepak";
}

function readStoredPrice(key: string, fallback: number): string {
  const stored = readLocalStorage(key);
  if (stored == null || stored.trim() === "") {
    return String(fallback);
  }
  const parsed = Number(stored);
  return Number.isFinite(parsed) ? String(parsed) : String(fallback);
}

function liveCandleStatus(payload: VariantDayScanPayload | null) {
  if (!payload) {
    return undefined;
  }
  if ("deeppro6" in payload && payload.deeppro6) {
    return payload.deeppro6;
  }
  if ("deeppro5" in payload && payload.deeppro5) {
    return payload.deeppro5;
  }
  return undefined;
}

function isSingleSymbolDayScanVariant(variant: DayScanRuleVariant): boolean {
  return (
    variant === "rulePnb" ||
    variant === "ruleSunpharma" ||
    isFavourableSymbolRuleVariant(variant)
  );
}

function descriptionForVariant(
  variant: DayScanRuleVariant,
  profitPct: number,
  deeppro3Lookback: number,
  deeppro5Minutes: number,
): string {
  const label = DAY_SCAN_RULE_VARIANT_LABEL[variant];
  const universe = `${SECTOR_WATCHLIST_SIZE} liquid NSE stocks (Bank, IT, Metal, Insurance, Automobile, Health, Energy, FMCG, Finance, Infra, Consumer, Telecom, Defence)`;
  const liveRefresh = ` If the selected date is today, the scan auto-refreshes every 10 minutes until ${DAY_SCAN_LIVE_REFRESH_UNTIL_IST} IST. Samco Trading follows Day Scan Simulator signals, not this full-day table.`;
  switch (variant) {
    case "deepak2":
      return `Scans ${universe} using ${label} rules (session starts 10:15 IST). May take several minutes depending on Kite response time.${liveRefresh}`;
    case "deepak3":
      return `Scans ${universe} using ${label} sure-shot filters (session 09:15 IST). May take several minutes depending on Kite response time.${liveRefresh}`;
    case "watchParty":
      return `Scans ${universe} for Deepak entries at 10:15 IST with Deepak-2 watch-party stop-loss exits. May take several minutes depending on Kite response time.${liveRefresh}`;
    case "deeppro":
      return `Scans ${universe} for ${label} Stch Mtm exhaustion reversals (pink-circle BUY/SELL, entry before 14:00 IST). May take several minutes depending on Kite response time.${liveRefresh}`;
    case "deeppro1":
      return `Scans ${universe} with ${label} — SMI black↔red cross entries (Stch Mtm 10,3,3) until 11:45 IST (one open position at a time). Exits: ${profitPct}% target, breakeven after 0.3% then return to entry, opposite-cross flip (also opens the new side if ≤ 11:45), or forced 15:00 exit. Separate from Deeppro exhaustion. May take several minutes depending on Kite response time.${liveRefresh}`;
    case "deeppro2":
      return `Scans ${universe} with ${label} — same SMI cross logic as Deeppro1 on 5-minute candles (Stch Mtm 10,3,3) until 11:45 IST. Exits: ${profitPct}% target, breakeven after 0.3% then return to entry, opposite-cross flip (also opens the new side if ≤ 11:45), or forced 15:00 exit. May take several minutes depending on Kite response time.${liveRefresh}`;
    case "deeppro3":
      return `Deeppro3 watches the live highest-bid and highest-offer graphs for the last ${deeppro3Lookback === 1 ? "1 minute" : `${deeppro3Lookback} minutes`}. BUY when both graphs have more BID than OFFER and price is climbing, and the last hour of 15-minute candles has more BB-upper proximity than BB-lower. SELL is the opposite. The suggestion is on the stock dashboard next to those graphs. This scan does not invent bid or offer touches.${liveRefresh}`;
    case "deeppro4":
      return `Deeppro4 watches the live highest bid and highest offer for 5 minutes across ${universe} when Day Scan Simulator is started. More highest-offer touches than highest-bid touches is a BUY. A climb that touches the highest offer while the highest bid price and quantity are close to that offer is also a BUY. SELL is the opposite. Signals go to Day Order Simulator and Samco immediately. Profit % and stop-loss % are the exits. This table shows the watch already running in the simulator.`;
    case "deeppro5":
      return `Deeppro5 starts when you click Run Scan, and watches three ${deeppro5Minutes}-minute candles from that moment. BUY when most highest-bid touches stepped up and three subsequent green candles crossed or closed within 0.30% of the upper band. SELL when most highest-offer touches stepped down and three subsequent red candles crossed or closed within 0.30% of the lower band. Profit % and the stop-loss % on this row close the trade. The page keeps updating until the three candles finish and while exits are still open.`;
    case "deeppro6":
      return `Deeppro6 starts when you click Run Scan, and watches three ${deeppro5Minutes}-minute candles from that moment. BUY when three candles in a row are green or red and each crossed the upper band by any amount, or its high closed within 0.30% of the upper band. SELL when three candles in a row are red or green and each crossed the lower band by any amount, or its low closed within 0.30% of the lower band. A larger cross is the stronger read. When those entries go to Day Order Simulator and Samco, the next three candles start and the results refresh. A stock that has just triggered, buy or sell, is skipped through the next 15 minutes, so an entry at 09:40 does not fire again at 09:55. Profit % and the stop-loss % on this row keep closing every open trade. Download the day's XLS for every entry and exit time. A past date is read from 09:15 IST through the close.`;
    case "rulePnb":
      return `Scans PNB only with ${label} — a separate RSI/SMI/BB proximity rule from the PNB favourable profit-range study (BUY quality / SELL quality / BUY extended, entry before 14:00 IST). Not mixed with Deepak or Deeppro and not applied to other stocks.${liveRefresh}`;
    case "ruleSunpharma":
      return `Scans SUNPHARMA only with ${label} — a separate RSI/SMI/BB proximity rule from the SUNPHARMA favourable profit-range study (BUY quality / SELL quality / BUY extended, entry before 14:00 IST). Not mixed with Deepak, Deeppro, or RulePNB and not applied to other stocks.${liveRefresh}`;
    case "ruleLtm":
    case "ruleIcicigi":
    case "ruleTechm":
    case "ruleTvsmotor":
    case "rulePolicybzr": {
      const symbol = FAVOURABLE_RULE_SYMBOL[variant];
      const ruleLabel = FAVOURABLE_RULE_LABEL[variant];
      return `Scans ${symbol} only with ${ruleLabel} — a separate RSI/SMI/BB proximity rule from the ${symbol} favourable profit-range study (BUY quality / SELL quality / BUY extended, entry before 14:00 IST). Not mixed with Deepak/Deeppro and not applied to other stocks.${liveRefresh}`;
    }
    case "deepak":
    default:
      return `Scans ${universe} using ${label} rules. May take several minutes depending on Kite response time.${liveRefresh}`;
  }
}

function rulesPanelVariant(
  variant: DayScanRuleVariant,
):
  | "deepak"
  | "deepak2"
  | "deepak3"
  | "deeppro"
  | "deeppro1"
  | "deeppro2"
  | "deeppro3"
  | "deeppro4"
  | "deeppro5"
  | "deeppro6"
  | "rulePnb"
  | "ruleSunpharma"
  | "ruleLtm"
  | "ruleIcicigi"
  | "ruleTechm"
  | "ruleTvsmotor"
  | "rulePolicybzr" {
  if (
    variant === "deepak2" ||
    variant === "deepak3" ||
    variant === "deeppro" ||
    variant === "deeppro1" ||
    variant === "deeppro2" ||
    variant === "deeppro3" ||
    variant === "deeppro4" ||
    variant === "deeppro5" ||
    variant === "deeppro6" ||
    variant === "rulePnb" ||
    variant === "ruleSunpharma" ||
    isFavourableSymbolRuleVariant(variant)
  ) {
    return variant;
  }
  return "deepak";
}

interface DeepakDayScanWidgetProps {
  isActive: boolean;
  refreshTrigger?: number;
}

export function DeepakDayScanWidget({
  isActive,
  refreshTrigger = 0,
}: DeepakDayScanWidgetProps) {
  const [date, setDate] = useState(todayIstDateKey);
  const [variant, setVariant] = useState<DayScanRuleVariant>(readStoredVariant);
  const [deeppro3Lookback, setDeeppro3Lookback] = useDeeppro3Lookback();
  const [deeppro5Minutes, setDeeppro5Minutes] = useDeeppro5Minutes();
  const [entryPriceMinInput, setEntryPriceMinInput] = useState(() =>
    readStoredPrice(ENTRY_MIN_STORAGE_KEY, DEFAULT_DAY_SCAN_ENTRY_PRICE_MIN),
  );
  const [entryPriceMaxInput, setEntryPriceMaxInput] = useState(() =>
    readStoredPrice(ENTRY_MAX_STORAGE_KEY, DEFAULT_DAY_SCAN_ENTRY_PRICE_MAX),
  );
  const [watchlistExpanded, setWatchlistExpanded] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const { data, loading, loadingElapsedSec, error, info, run, stop, reset, setDeeppro5Action } =
    useVariantDayScan(variant, deeppro3Lookback, deeppro5Minutes);
  const { stopLossPctInput, setStopLossPctInput, stopLossError } =
    useDayScanSimulationContext();
  const {
    profitPct,
    setProfitPct,
    saving: profitPctSaving,
  } = useSamcoProfitPct(isActive);
  const hasRunRef = useRef(false);
  const loadingRef = useRef(loading);
  loadingRef.current = loading;

  const variantLabel = DAY_SCAN_RULE_VARIANT_LABEL[variant];
  const entryPriceMin = parseDayScanEntryPriceInput(
    entryPriceMinInput,
    DEFAULT_DAY_SCAN_ENTRY_PRICE_MIN,
  );
  const entryPriceMax = parseDayScanEntryPriceInput(
    entryPriceMaxInput,
    DEFAULT_DAY_SCAN_ENTRY_PRICE_MAX,
  );

  const filteredData = useMemo(() => {
    if (!data) {
      return null;
    }
    return filterDayScanPayloadByEntryPrice(data, entryPriceMin, entryPriceMax);
  }, [data, entryPriceMin, entryPriceMax]);
  const candleStatus = liveCandleStatus(filteredData);

  const handleDeeppro3LookbackChange = (minutes: Deeppro3LookbackMinutes) => {
    setDeeppro3Lookback(minutes);
  };

  const handleDeeppro5MinutesChange = (minutes: Deeppro5Minutes) => {
    setDeeppro5Minutes(minutes);
  };

  useEffect(() => {
    hasRunRef.current = false;
    setHasStarted(false);
    reset();
  }, [deeppro3Lookback, deeppro5Minutes, reset]);

  const handleVariantChange = (next: DayScanRuleVariant) => {
    if (next === variant) {
      return;
    }
    setVariant(next);
    writeLocalStorage(VARIANT_STORAGE_KEY, next);
    hasRunRef.current = false;
    setHasStarted(false);
    reset();
  };

  const handleEntryPriceMinChange = (value: string) => {
    setEntryPriceMinInput(value);
    writeLocalStorage(ENTRY_MIN_STORAGE_KEY, value);
  };

  const handleEntryPriceMaxChange = (value: string) => {
    setEntryPriceMaxInput(value);
    writeLocalStorage(ENTRY_MAX_STORAGE_KEY, value);
  };

  const handleRun = () => {
    hasRunRef.current = true;
    setHasStarted(true);
    if (variant === "deeppro5" || variant === "deeppro6") {
      setDeeppro5Action("start");
    }
    void run(date);
    if (variant === "deeppro5" || variant === "deeppro6") {
      setDeeppro5Action("read");
    }
  };

  const handleStop = () => {
    if (variant === "deeppro5" || variant === "deeppro6") {
      setHasStarted(false);
      const stopScan = variant === "deeppro6" ? fetchDeeppro6DayScan : fetchDeeppro5DayScan;
      void stopScan(date, undefined, deeppro5Minutes, "stop");
    }
    stop();
  };

  useEffect(() => {
    if ((variant !== "deeppro5" && variant !== "deeppro6") || !hasStarted) {
      return;
    }
    const timer = window.setInterval(() => {
      if (loadingRef.current) {
        return;
      }
      setDeeppro5Action("read");
      void run(date);
    }, 5000);
    return () => {
      window.clearInterval(timer);
    };
  }, [date, deeppro5Minutes, hasStarted, run, setDeeppro5Action, variant]);

  useApplyRefreshTrigger(refreshTrigger, isActive, () => {
    if (hasRunRef.current) {
      void run(date);
    }
  });

  useDayScanLiveRefresh({
    date,
    hasStarted,
    loading,
    isActive,
    run,
  });

  return (
    <div hidden={!isActive}>
      <main className="mx-auto flex max-w-6xl flex-col gap-3 p-3">
        <DayScanRunControls
          date={date}
          onDateChange={(next) => {
            setDate(next);
            hasRunRef.current = false;
            setHasStarted(false);
            reset();
          }}
          loading={loading}
          onRun={handleRun}
          onStop={handleStop}
          ruleVariant={variant}
          onRuleVariantChange={handleVariantChange}
          entryPriceMin={entryPriceMinInput}
          entryPriceMax={entryPriceMaxInput}
          onEntryPriceMinChange={handleEntryPriceMinChange}
          onEntryPriceMaxChange={handleEntryPriceMaxChange}
          profitPct={profitPct}
          onProfitPctChange={(next) => {
            void setProfitPct(next);
          }}
          profitPctDisabled={profitPctSaving}
          deeppro3Lookback={deeppro3Lookback}
          onDeeppro3LookbackChange={handleDeeppro3LookbackChange}
          deeppro5Minutes={deeppro5Minutes}
          onDeeppro5MinutesChange={handleDeeppro5MinutesChange}
          stopLossPctInput={stopLossPctInput}
          onStopLossPctChange={setStopLossPctInput}
          stopLossError={stopLossError}
          description={descriptionForVariant(
            variant,
            profitPct,
            deeppro3Lookback,
            deeppro5Minutes,
          )}
        />

        {!isSingleSymbolDayScanVariant(variant) && (
          <SectorWatchlistPreview
            expanded={watchlistExpanded}
            onToggle={() => setWatchlistExpanded((value) => !value)}
          />
        )}
        <DeepakRulesPanel variant={rulesPanelVariant(variant)} />

        {loading && (
          <DayScanProgressBanner date={date} elapsedSeconds={loadingElapsedSec} />
        )}

        {info && (
          <section className="border border-kite-border bg-kite-surface p-3 text-xs text-kite-muted">
            {info}
          </section>
        )}

        {error && (
          <section className="border border-kite-red/30 bg-kite-surface p-3 text-xs text-kite-red">
            {error}
          </section>
        )}

        {!data && !loading && !error && !info && (
          <section className="border border-kite-border bg-kite-surface p-3 text-xs text-kite-muted">
            Pick a date and click Run Scan to evaluate {variantLabel} BUY/SELL signals across the
            sector watchlist.
          </section>
        )}

        {candleStatus && <Deeppro5WatchProgress status={candleStatus} />}

        {variant === "deeppro6" && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!filteredData || filteredData.trades.length === 0}
              onClick={() => {
                if (!filteredData) {
                  return;
                }
                downloadDeeppro6DayReport({
                  trades: filteredData.trades,
                  settings: {
                    date: filteredData.date,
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

        {filteredData && (
          <SectorBacktestResultsTable
            payload={filteredData}
            csvFilePrefix={CSV_PREFIX[variant]}
            showStopSummary={
              variant === "watchParty" || variant === "deeppro5" || variant === "deeppro6"
            }
            emptyMessage={
              candleStatus?.phase === "collecting" ? candleStatus.note : undefined
            }
          />
        )}
      </main>
    </div>
  );
}
