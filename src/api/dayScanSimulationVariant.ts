import { config } from "../config.js";
import {
  FAVOURABLE_SYMBOL_RULE_IDS,
  type FavourableSymbolRuleId,
} from "../rules/favourableSymbolRule.js";
import type { DayScanStrategy } from "../types.js";
import { SECTOR_WATCHLIST, type SectorWatchlistEntry } from "../symbols/sectorWatchlist.js";
import { parseDeeppro3LookbackMinutes } from "../rules/deeppro3Decision.js";
import type { Deeppro5Minutes } from "../rules/deeppro5Decision.js";
import type { ChartInterval } from "../utils/chartInterval.js";
import { chartIntervalForDeepproCrossRule } from "../utils/chartInterval.js";

/** Day Scan rule ids accepted by the candle-by-candle simulator. */
export type DayScanSimulationRuleVariant =
  | "deepak"
  | "deepak2"
  | "deepak3"
  | "watchParty"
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
  | "rulePolicybzr";

/**
 * Simulator variant selector values.
 * `all` keeps the classic Deepak + Deepak-2 + Watch Party combined replay.
 */
export type DayScanSimulationVariant = "all" | DayScanSimulationRuleVariant;

const RULE_VARIANTS = new Set<string>([
  "deepak",
  "deepak2",
  "deepak3",
  "watchParty",
  "deeppro",
  "deeppro1",
  "deeppro2",
  "deeppro3",
  "deeppro4",
  "deeppro5",
  "deeppro6",
  "rulePnb",
  "ruleSunpharma",
  "ruleLtm",
  "ruleIcicigi",
  "ruleTechm",
  "ruleTvsmotor",
  "rulePolicybzr",
]);

const FAVOURABLE_LOCKED_SYMBOL: Record<FavourableSymbolRuleId, string> = {
  ruleLtm: "LTM",
  ruleIcicigi: "ICICIGI",
  ruleTechm: "TECHM",
  ruleTvsmotor: "TVSMOTOR",
  rulePolicybzr: "POLICYBZR",
};

export function isDayScanSimulationVariant(
  value: string | null | undefined,
): value is DayScanSimulationVariant {
  return value === "all" || (typeof value === "string" && RULE_VARIANTS.has(value));
}

export function parseDayScanSimulationVariant(
  value: string | null | undefined,
): DayScanSimulationVariant {
  if (isDayScanSimulationVariant(value)) {
    return value;
  }
  return "all";
}

export function dayScanStrategyForVariant(
  variant: DayScanSimulationRuleVariant,
): DayScanStrategy {
  switch (variant) {
    case "deepak2":
      return "deepak-2";
    case "deepak3":
      return "deepak-3";
    case "watchParty":
      return "deepak-watch-party";
    case "deeppro":
      return "deeppro";
    case "deeppro1":
      return "deeppro1";
    case "deeppro2":
      return "deeppro2";
    case "deeppro3":
      return "deeppro3";
    case "deeppro4":
      return "deeppro4";
    case "deeppro5":
      return "deeppro5";
    case "deeppro6":
      return "deeppro6";
    case "rulePnb":
      return "rulePnb";
    case "ruleSunpharma":
      return "ruleSunpharma";
    case "ruleLtm":
      return "ruleLtm";
    case "ruleIcicigi":
      return "ruleIcicigi";
    case "ruleTechm":
      return "ruleTechm";
    case "ruleTvsmotor":
      return "ruleTvsmotor";
    case "rulePolicybzr":
      return "rulePolicybzr";
    case "deepak":
    default:
      return "deepak";
  }
}

export function lockedTradingSymbolForSimulationVariant(
  variant: DayScanSimulationVariant,
): string | null {
  if (variant === "rulePnb") {
    return config.rulePnb.tradingSymbol;
  }
  if (variant === "ruleSunpharma") {
    return config.ruleSunpharma.tradingSymbol;
  }
  if (
    variant === "ruleLtm" ||
    variant === "ruleIcicigi" ||
    variant === "ruleTechm" ||
    variant === "ruleTvsmotor" ||
    variant === "rulePolicybzr"
  ) {
    return FAVOURABLE_LOCKED_SYMBOL[variant];
  }
  return null;
}

export function isFavourableSimulationVariant(
  variant: DayScanSimulationVariant,
): variant is FavourableSymbolRuleId {
  return (FAVOURABLE_SYMBOL_RULE_IDS as readonly string[]).includes(variant);
}

/** Watchlist entries evaluated for this simulation variant. */
/** Candle interval used when prefetching market data for a simulator variant. */
export function chartIntervalForSimulationVariant(
  variant: DayScanSimulationVariant,
): ChartInterval {
  if (variant === "deeppro2") {
    return "5m";
  }
  if (variant === "deeppro3") {
    return "15m";
  }
  return "15m";
}

/** Past-date Deeppro6 replays the candle size selected on the page. */
export function chartIntervalForDeeppro6Minutes(
  minutes: Deeppro5Minutes,
): ChartInterval {
  if (minutes === 15) {
    return "15m";
  }
  if (minutes === 10) {
    return "10m";
  }
  return "5m";
}

/** Frame-cache key. Deeppro3 windows do not share a frame. */
export function simulationCacheVariant(
  variant: DayScanSimulationVariant,
  lookbackMinutes?: number,
): string {
  if (variant !== "deeppro3") {
    return variant;
  }
  return `deeppro3:${parseDeeppro3LookbackMinutes(lookbackMinutes)}`;
}

export function watchlistForSimulationVariant(
  variant: DayScanSimulationVariant,
): SectorWatchlistEntry[] {
  const locked = lockedTradingSymbolForSimulationVariant(variant);
  if (!locked) {
    return SECTOR_WATCHLIST;
  }
  const entry = SECTOR_WATCHLIST.find((item) => item.tradingSymbol === locked);
  if (entry) {
    return [entry];
  }
  // Symbol may not be on the sector watchlist (still allow a synthetic entry).
  return [
    {
      tradingSymbol: locked,
      sector: "Finance",
    },
  ];
}
