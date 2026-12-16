import type { ReactNode } from "react";

import { Deeppro1ProfitPctSelect } from "./Deeppro1ProfitPctSelect";
import { Deeppro3LookbackSelect } from "./Deeppro3LookbackSelect";
import { Deeppro5MinutesSelect } from "./Deeppro5MinutesSelect";
import type { Deeppro3LookbackMinutes } from "../utils/deeppro3Lookback";
import type { Deeppro5Minutes } from "../utils/deeppro5Minutes";
import type { DayScanRuleVariant } from "../hooks/useVariantDayScan";
import { DAY_SCAN_RULE_VARIANT_OPTIONS } from "../hooks/useVariantDayScan";

interface DayScanRunControlsProps {
  date: string;
  onDateChange: (date: string) => void;
  loading: boolean;
  onRun: () => void;
  onStop: () => void;
  description: ReactNode;
  ruleVariant?: DayScanRuleVariant;
  onRuleVariantChange?: (variant: DayScanRuleVariant) => void;
  entryPriceMin?: string;
  entryPriceMax?: string;
  onEntryPriceMinChange?: (value: string) => void;
  onEntryPriceMaxChange?: (value: string) => void;
  /** Shared Samco Deeppro1 profit target %. */
  profitPct?: number;
  onProfitPctChange?: (profitPct: number) => void;
  profitPctDisabled?: boolean;
  deeppro3Lookback?: Deeppro3LookbackMinutes;
  onDeeppro3LookbackChange?: (minutes: Deeppro3LookbackMinutes) => void;
  deeppro5Minutes?: Deeppro5Minutes;
  onDeeppro5MinutesChange?: (minutes: Deeppro5Minutes) => void;
  /** Shared stop-loss %. Blank or 0 is off. Shown for Deeppro5. */
  stopLossPctInput?: string;
  onStopLossPctChange?: (value: string) => void;
  stopLossError?: string | null;
  /** Prefix for input ids when multiple day-scan control blocks are mounted. */
  idPrefix?: string;
}

export function DayScanRunControls({
  date,
  onDateChange,
  loading,
  onRun,
  onStop,
  description,
  ruleVariant,
  onRuleVariantChange,
  entryPriceMin,
  entryPriceMax,
  onEntryPriceMinChange,
  onEntryPriceMaxChange,
  profitPct,
  onProfitPctChange,
  profitPctDisabled = false,
  deeppro3Lookback,
  onDeeppro3LookbackChange,
  deeppro5Minutes,
  onDeeppro5MinutesChange,
  stopLossPctInput,
  onStopLossPctChange,
  stopLossError = null,
  idPrefix = "dayscan",
}: DayScanRunControlsProps) {
  const dateId = `${idPrefix}-session-date`;
  const variantId = `${idPrefix}-rule-variant`;
  const minPriceId = `${idPrefix}-entry-price-min`;
  const maxPriceId = `${idPrefix}-entry-price-max`;
  const profitPctId = `${idPrefix}-profit-pct`;
  const stopLossId = `${idPrefix}-stop-loss`;
  const showPriceRange =
    entryPriceMin != null &&
    entryPriceMax != null &&
    onEntryPriceMinChange != null &&
    onEntryPriceMaxChange != null;
  const showProfitPct = profitPct != null && onProfitPctChange != null;

  return (
    <section className="border border-kite-border bg-kite-surface p-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-kite-muted" htmlFor={dateId}>
          Session date
          <input
            id={dateId}
            type="date"
            value={date}
            onChange={(event) => onDateChange(event.target.value)}
            disabled={loading}
            className="rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-sm text-kite-text disabled:opacity-50"
          />
        </label>
        {ruleVariant != null && onRuleVariantChange != null && (
          <label className="flex flex-col gap-1 text-xs text-kite-muted" htmlFor={variantId}>
            Rule variant
            <select
              id={variantId}
              value={ruleVariant}
              onChange={(event) =>
                onRuleVariantChange(event.target.value as DayScanRuleVariant)
              }
              disabled={loading}
              className="rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-sm text-kite-text focus:border-kite-orange focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              {DAY_SCAN_RULE_VARIANT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {showPriceRange && (
          <>
            <label
              className="flex flex-col gap-1 text-xs text-kite-muted"
              htmlFor={minPriceId}
            >
              Entry min ₹
              <input
                id={minPriceId}
                type="number"
                min={0}
                step="0.01"
                value={entryPriceMin}
                onChange={(event) => onEntryPriceMinChange(event.target.value)}
                disabled={loading}
                className="w-28 rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-sm text-kite-text disabled:opacity-50"
              />
            </label>
            <label
              className="flex flex-col gap-1 text-xs text-kite-muted"
              htmlFor={maxPriceId}
            >
              Entry max ₹
              <input
                id={maxPriceId}
                type="number"
                min={0}
                step="0.01"
                value={entryPriceMax}
                onChange={(event) => onEntryPriceMaxChange(event.target.value)}
                disabled={loading}
                className="w-28 rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-sm text-kite-text disabled:opacity-50"
              />
            </label>
          </>
        )}
        {ruleVariant === "deeppro3" &&
          deeppro3Lookback != null &&
          onDeeppro3LookbackChange != null && (
            <Deeppro3LookbackSelect
              id={`${idPrefix}-deeppro3-window`}
              value={deeppro3Lookback}
              disabled={loading}
              onChange={onDeeppro3LookbackChange}
            />
          )}
        {(ruleVariant === "deeppro5" || ruleVariant === "deeppro6") &&
          deeppro5Minutes != null &&
          onDeeppro5MinutesChange != null && (
            <Deeppro5MinutesSelect
              id={`${idPrefix}-deeppro5-minutes`}
              value={deeppro5Minutes}
              disabled={loading}
              onChange={onDeeppro5MinutesChange}
            />
          )}
        {(ruleVariant === "deeppro5" || ruleVariant === "deeppro6") && onStopLossPctChange != null && (
          <label className="flex flex-col gap-1 text-xs text-kite-muted" htmlFor={stopLossId}>
            Stop-loss %
            <input
              id={stopLossId}
              type="number"
              min={0}
              max={100}
              step={0.1}
              inputMode="decimal"
              value={stopLossPctInput ?? ""}
              placeholder="off"
              disabled={loading}
              onChange={(event) => onStopLossPctChange(event.target.value)}
              className="w-28 rounded-sm border border-kite-border bg-kite-bg px-2 py-1.5 text-sm text-kite-text disabled:opacity-50"
            />
          </label>
        )}
        {showProfitPct && (
          <Deeppro1ProfitPctSelect
            id={profitPctId}
            value={profitPct}
            onChange={onProfitPctChange}
            disabled={loading || profitPctDisabled}
          />
        )}
        <button
          type="button"
          onClick={onRun}
          disabled={loading || date.length === 0}
          className="cursor-pointer rounded-sm border border-kite-orange bg-kite-orange px-3 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Scanning…" : "Run Scan"}
        </button>
        <button
          type="button"
          onClick={onStop}
          disabled={!loading}
          className="cursor-pointer rounded-sm border border-kite-border bg-kite-bg px-3 py-1.5 text-xs font-medium text-kite-text disabled:cursor-not-allowed disabled:opacity-50"
        >
          Stop
        </button>
      </div>
      <p className="m-0 mt-2 text-xs text-kite-muted">{description}</p>
      {(ruleVariant === "deeppro5" || ruleVariant === "deeppro6") && onStopLossPctChange != null && (
        <p className="m-0 mt-1 text-[11px] text-kite-muted">
          Stop-loss % is shared with Day Scan Simulator, Day Order Simulator, and Samco.
          Blank or 0 leaves it off.
        </p>
      )}
      {stopLossError && (
        <p className="m-0 mt-1 text-[11px] text-kite-red">{stopLossError}</p>
      )}
      {showPriceRange && (
        <p className="m-0 mt-1 text-[11px] text-kite-muted">
          Results and Samco push only include trades with entry price in ₹{entryPriceMin}–
          ₹{entryPriceMax}.
        </p>
      )}
      {showProfitPct && (
        <p className="m-0 mt-1 text-[11px] text-kite-muted">
          Profit % sets the Deeppro1 mid-price target (shared with Day Scan Simulator, Day
          Order Simulator, and Samco). Changing it clears Day Scan Simulator cache.
        </p>
      )}
    </section>
  );
}
