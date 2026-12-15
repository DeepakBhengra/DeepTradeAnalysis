import { isSamcoRuleVariant, type SamcoRuleVariant } from "./samcoRuleVariant";
import { normalizeStopLossPct } from "./stopLossPct";

export const SHARED_QUANTITY_STORAGE_KEY = "shared-trade-quantity";
export const SHARED_STOP_LOSS_STORAGE_KEY = "shared-trade-stop-loss-pct";

export const DEFAULT_SHARED_QUANTITY = 100;
export const MIN_SHARED_QUANTITY = 1;
export const MAX_SHARED_QUANTITY = 10_000;

/** Blank or 0 disables stop-loss. Invalid text returns null and is rejected separately. */
export function parseSharedQuantity(text: string): number | null {
  const parsed = Number.parseInt(text.trim(), 10);
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_SHARED_QUANTITY ||
    parsed > MAX_SHARED_QUANTITY
  ) {
    return null;
  }
  return parsed;
}

export function parseSharedStopLossInput(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return normalizeStopLossPct(parsed);
}

export function sharedStopLossInputError(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "") {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return "Stop-loss % must be blank, 0 (off), or a positive number.";
  }
  if (parsed > 100) {
    return "Stop-loss % cannot exceed 100.";
  }
  return null;
}

/**
 * Day Scan Simulator `all` is the combined Deepak replay.
 * Samco stores that as `deepak+deepak2`.
 * Variants Samco cannot trade (deeppro3, single-symbol rules) return null.
 * Deeppro4 and Deeppro5 are tradable: their order-book signals are placed immediately.
 */
export function simulationVariantToSamcoRule(
  variant: string,
): SamcoRuleVariant | null {
  if (variant === "all") {
    return "deepak+deepak2";
  }
  return isSamcoRuleVariant(variant) ? variant : null;
}
