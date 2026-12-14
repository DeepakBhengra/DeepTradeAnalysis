export const BB_PROXIMITY_MINUTES = [5, 10, 15] as const;

export type BbProximityMinutes = (typeof BB_PROXIMITY_MINUTES)[number];

export type BbProximityKiteInterval = "5minute" | "10minute" | "15minute";

export function parseBbProximityMinutes(value: unknown): BbProximityMinutes | null {
  const parsed = typeof value === "number" ? value : Number(value);
  if (parsed === 5 || parsed === 10 || parsed === 15) {
    return parsed;
  }
  return null;
}

export function kiteIntervalForBbProximity(
  minutes: BbProximityMinutes,
): BbProximityKiteInterval {
  if (minutes === 5) {
    return "5minute";
  }
  if (minutes === 10) {
    return "10minute";
  }
  return "15minute";
}
