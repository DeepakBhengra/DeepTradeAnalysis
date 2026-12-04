import { useEffect, useRef, useState } from "react";

import {
  fetchSamcoSettings,
  pushDayScanSignalsToSamco,
  updateSamcoSettings,
} from "../api/samco";
import type { DayScanSimulationPayload } from "../types/backtest";
import { readLocalStorage, writeLocalStorage } from "../utils/safeStorage";
import {
  SHARED_QUANTITY_STORAGE_KEY,
  SHARED_STOP_LOSS_STORAGE_KEY,
  parseSharedQuantity,
  parseSharedStopLossInput,
  sharedStopLossInputError,
  simulationVariantToSamcoRule,
} from "../utils/sharedTradeSettings";
import { simulationPayloadToSamcoTrades } from "../utils/simulationSamcoTrades";

interface SharedSamcoSyncInput {
  ruleVariant: string;
  entryPriceMin: number;
  entryPriceMax: number;
  quantityInput: string;
  stopLossPctInput: string;
  setQuantityInput: (value: string) => void;
  setStopLossPctInput: (value: string) => void;
  data: DayScanSimulationPayload | null;
  refetchCurrent: () => void;
}

/**
 * Keeps Samco runtime settings and the Samco signal snapshot aligned with the
 * shared simulator controls. A change on any of the three widgets updates this
 * state first; this hook writes it through to Samco.
 */
export function useSharedSamcoSync(input: SharedSamcoSyncInput): { note: string | null } {
  const [hydrated, setHydrated] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const inputRef = useRef(input);
  inputRef.current = input;
  const lastStopLossRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const settings = await fetchSamcoSettings();
        if (cancelled) {
          return;
        }
        if (readLocalStorage(SHARED_QUANTITY_STORAGE_KEY) == null) {
          const text = String(settings.effectiveQuantity);
          inputRef.current.setQuantityInput(text);
          writeLocalStorage(SHARED_QUANTITY_STORAGE_KEY, text);
        }
        if (readLocalStorage(SHARED_STOP_LOSS_STORAGE_KEY) == null) {
          const text =
            settings.stopLossPct == null ? "" : String(settings.stopLossPct);
          inputRef.current.setStopLossPctInput(text);
          writeLocalStorage(SHARED_STOP_LOSS_STORAGE_KEY, text);
        }
      } catch {
        // The on-screen values stay shared across widgets when the API is down.
      } finally {
        if (!cancelled) {
          setHydrated(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const {
    ruleVariant,
    entryPriceMin,
    entryPriceMax,
    quantityInput,
    stopLossPctInput,
    data,
    refetchCurrent,
  } = input;

  useEffect(() => {
    if (!hydrated) {
      return;
    }

    const quantity = parseSharedQuantity(quantityInput);
    const stopLossError = sharedStopLossInputError(stopLossPctInput);
    const stopLossPct = parseSharedStopLossInput(stopLossPctInput);
    const rule = simulationVariantToSamcoRule(ruleVariant);
    const stopLossChanged =
      lastStopLossRef.current != null && lastStopLossRef.current !== stopLossPctInput;
    lastStopLossRef.current = stopLossPctInput;

    const timer = window.setTimeout(() => {
      void (async () => {
        if (
          quantity == null ||
          stopLossError != null ||
          entryPriceMin > entryPriceMax ||
          entryPriceMax <= 0
        ) {
          setNote(
            stopLossError ??
              "Enter a valid quantity, entry range, and stop-loss before sharing them.",
          );
          return;
        }

        try {
          await updateSamcoSettings({
            quantity,
            entryPriceMin,
            entryPriceMax,
            stopLossPct,
            ...(rule ? { ruleVariant: rule } : {}),
          });

          const frame = inputRef.current.data;
          if (stopLossChanged && frame) {
            inputRef.current.refetchCurrent();
          }

          if (!rule) {
            setNote(
              "Date, prices, quantity, profit %, and stop-loss are shared. Samco does not place orders for this rule.",
            );
            return;
          }

          if (!frame) {
            setNote(
              "Date, rule, entry range, profit %, stop-loss, and quantity are shared across Day Scan Simulator, Day Order Simulator, and Samco Trading.",
            );
            return;
          }

          const trades = simulationPayloadToSamcoTrades(frame);
          const pushed = await pushDayScanSignalsToSamco({
            date: frame.date,
            variant: ruleVariant,
            trades,
          });
          const applied = pushed.materialize;
          const placed = applied?.entriesPlaced ?? 0;
          const exited = applied?.exitsPlaced ?? 0;
          setNote(
            `Samco matches this Day Scan Simulator frame (${frame.simulation.simulatedTimeIst} IST): ${trades.length} signal(s), ${placed} new entr${placed === 1 ? "y" : "ies"}, ${exited} exit(s).`,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          setNote(`Settings are shared on screen. Samco update skipped: ${message}`);
        }
      })();
    }, 400);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    hydrated,
    ruleVariant,
    entryPriceMin,
    entryPriceMax,
    quantityInput,
    stopLossPctInput,
    data,
    refetchCurrent,
  ]);

  return { note };
}
