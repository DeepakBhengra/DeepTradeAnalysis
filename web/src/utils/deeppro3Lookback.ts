import { useEffect, useState } from "react";

import { readLocalStorage, writeLocalStorage } from "./safeStorage";

export const DEEPPRO3_LOOKBACK_OPTIONS = [1, 5, 15] as const;
export type Deeppro3LookbackMinutes = (typeof DEEPPRO3_LOOKBACK_OPTIONS)[number];
export const DEEPPRO3_DEFAULT_LOOKBACK: Deeppro3LookbackMinutes = 5;
export const DEEPPRO3_LOOKBACK_STORAGE_KEY = "deeppro3-lookback-minutes";
const DEEPPRO3_LOOKBACK_EVENT = "deeppro3-lookback-change";

export function parseDeeppro3LookbackMinutes(
  value: unknown,
): Deeppro3LookbackMinutes {
  const parsed = typeof value === "number" ? value : Number(value);
  if (parsed === 1 || parsed === 5 || parsed === 15) {
    return parsed;
  }
  return DEEPPRO3_DEFAULT_LOOKBACK;
}

export function deeppro3LookbackLabel(minutes: Deeppro3LookbackMinutes): string {
  return minutes === 1 ? "Last 1 min" : `Last ${minutes} min`;
}

export function useDeeppro3Lookback(): [
  Deeppro3LookbackMinutes,
  (minutes: Deeppro3LookbackMinutes) => void,
] {
  const [value, setValue] = useState<Deeppro3LookbackMinutes>(() =>
    parseDeeppro3LookbackMinutes(readLocalStorage(DEEPPRO3_LOOKBACK_STORAGE_KEY)),
  );

  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      setValue(parseDeeppro3LookbackMinutes(detail));
    };
    window.addEventListener(DEEPPRO3_LOOKBACK_EVENT, onChange);
    return () => window.removeEventListener(DEEPPRO3_LOOKBACK_EVENT, onChange);
  }, []);

  const setLookback = (minutes: Deeppro3LookbackMinutes) => {
    setValue(minutes);
    writeLocalStorage(DEEPPRO3_LOOKBACK_STORAGE_KEY, String(minutes));
    window.dispatchEvent(
      new CustomEvent(DEEPPRO3_LOOKBACK_EVENT, { detail: minutes }),
    );
  };

  return [value, setLookback];
}
