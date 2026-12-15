export const BB_PROXIMITY_MINUTES = [5, 10, 15] as const;

export type BbProximityMinutes = (typeof BB_PROXIMITY_MINUTES)[number];

export const BB_PROXIMITY_MINUTES_STORAGE_KEY = "bb-proximity-minutes";

/** How often today's BB Proximity scan is reloaded while the page stays open. */
export const BB_PROXIMITY_LIVE_POLL_MS = 15_000;

export function parseBbProximityMinutes(value: unknown): BbProximityMinutes {
  const parsed = typeof value === "number" ? value : Number(value);
  if (parsed === 5 || parsed === 10 || parsed === 15) {
    return parsed;
  }
  return 15;
}

export function readStoredBbProximityMinutes(): BbProximityMinutes {
  if (typeof localStorage === "undefined") {
    return 15;
  }
  try {
    return parseBbProximityMinutes(localStorage.getItem(BB_PROXIMITY_MINUTES_STORAGE_KEY));
  } catch {
    return 15;
  }
}

export function writeStoredBbProximityMinutes(minutes: BbProximityMinutes): void {
  if (typeof localStorage === "undefined") {
    return;
  }
  try {
    localStorage.setItem(BB_PROXIMITY_MINUTES_STORAGE_KEY, String(minutes));
  } catch {
    // Ignore quota / private-browsing errors.
  }
}
