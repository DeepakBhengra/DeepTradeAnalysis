import { useEffect, useState } from "react";

import { readLocalStorage, writeLocalStorage } from "./safeStorage";

export const DEEPPRO5_MINUTES = [5, 10, 15] as const;
export type Deeppro5Minutes = (typeof DEEPPRO5_MINUTES)[number];
export const DEEPPRO5_DEFAULT_MINUTES: Deeppro5Minutes = 5;
export const DEEPPRO5_MINUTES_STORAGE_KEY = "deeppro5-minutes";
const DEEPPRO5_MINUTES_EVENT = "deeppro5-minutes-change";

export function parseDeeppro5Minutes(value: unknown): Deeppro5Minutes {
  const parsed = typeof value === "number" ? value : Number(value);
  if (parsed === 5 || parsed === 10 || parsed === 15) {
    return parsed;
  }
  return DEEPPRO5_DEFAULT_MINUTES;
}

export function useDeeppro5Minutes(): [Deeppro5Minutes, (minutes: Deeppro5Minutes) => void] {
  const [value, setValue] = useState<Deeppro5Minutes>(() =>
    parseDeeppro5Minutes(readLocalStorage(DEEPPRO5_MINUTES_STORAGE_KEY)),
  );

  useEffect(() => {
    const onChange = (event: Event) => {
      setValue(parseDeeppro5Minutes((event as CustomEvent<unknown>).detail));
    };
    window.addEventListener(DEEPPRO5_MINUTES_EVENT, onChange);
    return () => window.removeEventListener(DEEPPRO5_MINUTES_EVENT, onChange);
  }, []);

  const setMinutes = (minutes: Deeppro5Minutes) => {
    const next = parseDeeppro5Minutes(minutes);
    setValue(next);
    writeLocalStorage(DEEPPRO5_MINUTES_STORAGE_KEY, String(next));
    window.dispatchEvent(new CustomEvent(DEEPPRO5_MINUTES_EVENT, { detail: next }));
  };

  return [value, setMinutes];
}
