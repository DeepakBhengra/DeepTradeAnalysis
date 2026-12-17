export type ChartInterval = "15m" | "10m" | "5m" | "1m";

export function intervalMinutes(interval: ChartInterval): number {
  if (interval === "1m") {
    return 1;
  }
  if (interval === "5m") {
    return 5;
  }
  if (interval === "10m") {
    return 10;
  }
  return 15;
}

export function kiteHistoricalInterval(
  interval: ChartInterval,
): "minute" | "5minute" | "10minute" | "15minute" {
  if (interval === "1m") {
    return "minute";
  }
  if (interval === "5m") {
    return "5minute";
  }
  if (interval === "10m") {
    return "10minute";
  }
  return "15minute";
}

export function chartIntervalForDeepproCrossRule(
  ruleId: "deeppro1" | "deeppro2",
): ChartInterval {
  return ruleId === "deeppro2" ? "5m" : "15m";
}
