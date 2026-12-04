import { useEffect, useMemo, useRef, useState } from "react";

import { pushDayScanSignalsToSamco } from "../api/samco";
import { DayScanProgressBanner } from "../components/DayScanProgressBanner";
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
import { DAY_SCAN_LIVE_REFRESH_UNTIL_IST, todayIstDateKey } from "../utils/istTime";
import { isSamcoRuleVariant } from "../utils/samcoRuleVariant";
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
): string {
  const label = DAY_SCAN_RULE_VARIANT_LABEL[variant];
  const universe = `${SECTOR_WATCHLIST_SIZE} liquid NSE stocks (Bank, IT, Metal, Insurance, Automobile, Health, Energy, FMCG, Finance, Infra, Consumer, Telecom, Defence)`;
  const liveRefresh = ` If the selected date is today, the scan auto-refreshes every 10 minutes until ${DAY_SCAN_LIVE_REFRESH_UNTIL_IST} IST. Only new signals (not already in the Samco ledger) are applied on each push.`;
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
      return `Scans ${universe} with ${label} on 1-minute candles. The window selector uses the last ${deeppro3Lookback === 1 ? "1 minute" : `${deeppro3Lookback} minutes`}. BUY when that window has more BID touches than OFFER touches, more BB-upper proximity than BB-lower, and price is rising. SELL is the opposite. One position at a time. Exits: ${profitPct}% target, breakeven after 0.3% then return to entry, or forced 15:00 exit. May take several minutes depending on Kite response time.${liveRefresh}`;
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
  const [entryPriceMinInput, setEntryPriceMinInput] = useState(() =>
    readStoredPrice(ENTRY_MIN_STORAGE_KEY, DEFAULT_DAY_SCAN_ENTRY_PRICE_MIN),
  );
  const [entryPriceMaxInput, setEntryPriceMaxInput] = useState(() =>
    readStoredPrice(ENTRY_MAX_STORAGE_KEY, DEFAULT_DAY_SCAN_ENTRY_PRICE_MAX),
  );
  const [watchlistExpanded, setWatchlistExpanded] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const { data, loading, loadingElapsedSec, error, info, run, stop, reset } =
    useVariantDayScan(variant, deeppro3Lookback);
  const {
    profitPct,
    setProfitPct,
    saving: profitPctSaving,
  } = useSamcoProfitPct(isActive);
  const hasRunRef = useRef(false);
  const [samcoPushInfo, setSamcoPushInfo] = useState<string | null>(null);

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

  const filteredOutCount = data
    ? data.trades.length - (filteredData?.trades.length ?? 0)
    : 0;

  useEffect(() => {
    if (!filteredData || !isSamcoRuleVariant(variant)) {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const pushResult = await pushDayScanSignalsToSamco({
          date: filteredData.date,
          variant,
          runAt: filteredData.runAt,
          trades: filteredData.trades.map((trade) => ({
            tradingSymbol: trade.tradingSymbol,
            symbol: trade.symbol,
            sector: trade.sector,
            side: trade.side,
            scenarioNumber: trade.scenarioNumber,
            scenarioKey: trade.scenarioKey,
            entryTimeIst: trade.entryTimeIst,
            entryPrice: trade.entryPrice,
            exitTimeIst: trade.exitTimeIst,
            exitPrice: trade.exitPrice,
            targetHit: trade.targetHit,
            exitReason: trade.exitReason ?? null,
            stopLossHit: trade.stopLossHit,
            markPrice: trade.markPrice ?? null,
          })),
        });
        if (!cancelled) {
          const applied = pushResult.materialize;
          const skipped =
            applied?.entriesSkipped && applied.entriesSkipped > 0
              ? ` · skipped ${applied.entriesSkipped} already-applied`
              : "";
          const rangeNote =
            filteredOutCount > 0
              ? ` · ${filteredOutCount} outside ₹${entryPriceMin}–₹${entryPriceMax}`
              : "";
          setSamcoPushInfo(
            applied
              ? `Pushed Day Scan → Samco (${variantLabel}): ${applied.entriesPlaced} new entr${applied.entriesPlaced === 1 ? "y" : "ies"} / ${applied.exitsPlaced} exit(s) applied (${applied.mode})${skipped}${rangeNote}. Duplicate signal keys are not re-sent to the ledger.`
              : `Pushed ${filteredData.trades.length} Day Scan trade(s) to Samco Trading (${variantLabel})${rangeNote}.`,
          );
        }
      } catch (pushError) {
        if (!cancelled) {
          const message =
            pushError instanceof Error ? pushError.message : String(pushError);
          setSamcoPushInfo(`Samco push skipped: ${message}`);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    filteredData,
    variant,
    variantLabel,
    filteredOutCount,
    entryPriceMin,
    entryPriceMax,
  ]);

  const handleDeeppro3LookbackChange = (minutes: Deeppro3LookbackMinutes) => {
    setDeeppro3Lookback(minutes);
  };

  useEffect(() => {
    hasRunRef.current = false;
    setHasStarted(false);
    reset();
  }, [deeppro3Lookback, reset]);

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
    void run(date);
  };

  useEffect(() => {
    if (refreshTrigger > 0 && isActive && hasRunRef.current) {
      void run(date);
    }
  }, [refreshTrigger, isActive, run, date]);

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
          onStop={stop}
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
          description={descriptionForVariant(variant, profitPct, deeppro3Lookback)}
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

        {samcoPushInfo && (
          <section className="border border-kite-border bg-kite-surface p-3 text-xs text-kite-muted">
            {samcoPushInfo}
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

        {filteredData && (
          <SectorBacktestResultsTable
            payload={filteredData}
            csvFilePrefix={CSV_PREFIX[variant]}
            showStopSummary={variant === "watchParty"}
          />
        )}
      </main>
    </div>
  );
}
