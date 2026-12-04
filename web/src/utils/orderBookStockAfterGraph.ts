import type { OrderBookTouchSide } from "../types/orderBook";
import { IST_TIMEZONE } from "./istTime";
import type { FiveMinTouchMove, PriceMoveDirection } from "./orderBookFiveMinAnalysis";

export interface StockAfterPoint {
  id: string;
  stock: number;
  after: number;
  side: OrderBookTouchSide;
  marker: "BID" | "OFFER" | "BOTH";
  levelPrice: number;
  change: number | null;
  direction: PriceMoveDirection;
  recordedAtIst: string;
  recordedAtMs: number;
}

export interface StockTimePoint {
  id: string;
  stock: number;
  side: OrderBookTouchSide;
  marker: "BID" | "OFFER" | "BOTH";
  levelPrice: number;
  recordedAtIst: string;
  recordedAtMs: number;
}

export function touchedSideMarker(
  side: OrderBookTouchSide,
): StockAfterPoint["marker"] {
  if (side === "highest_offer") {
    return "OFFER";
  }
  if (side === "highest_bid") {
    return "BID";
  }
  return "BOTH";
}

export function touchedLevelPrice(row: FiveMinTouchMove): number {
  const { event } = row;
  if (event.touched === "highest_offer" && event.highestOfferPrice != null) {
    return event.highestOfferPrice;
  }
  if (event.touched === "highest_bid" && event.highestBidPrice != null) {
    return event.highestBidPrice;
  }
  return event.stockPrice;
}

function recordedAtMs(iso: string): number {
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : Number.NaN;
}

export function buildStockAfterPoints(
  touches: FiveMinTouchMove[],
): StockAfterPoint[] {
  return touches.flatMap((row) => {
    if (row.afterPrice == null || !Number.isFinite(row.afterPrice)) {
      return [];
    }
    const atMs = recordedAtMs(row.event.recordedAtIso);
    if (!Number.isFinite(atMs)) {
      return [];
    }
    return [
      {
        id: row.event.recordedAtIso,
        stock: row.event.stockPrice,
        after: row.afterPrice,
        side: row.event.touched,
        marker: touchedSideMarker(row.event.touched),
        levelPrice: touchedLevelPrice(row),
        change: row.change,
        direction: row.direction,
        recordedAtIst: row.event.recordedAtIst,
        recordedAtMs: atMs,
      },
    ];
  });
}

/** Drop older sessions so the time axis is the latest continuous watch. */
export const ORDER_BOOK_TIME_CLUSTER_GAP_MS = 2 * 60_000;

export function latestTimeCluster(
  points: StockTimePoint[],
  maxGapMs: number = ORDER_BOOK_TIME_CLUSTER_GAP_MS,
): StockTimePoint[] {
  if (points.length === 0) {
    return points;
  }
  const sorted = [...points].sort(
    (left, right) => left.recordedAtMs - right.recordedAtMs,
  );
  let start = sorted.length - 1;
  for (let index = sorted.length - 1; index > 0; index -= 1) {
    const newer = sorted[index];
    const older = sorted[index - 1];
    if (!newer || !older || newer.recordedAtMs - older.recordedAtMs >= maxGapMs) {
      break;
    }
    start = index - 1;
  }
  return sorted.slice(start);
}

export function buildStockTimePoints(
  touches: FiveMinTouchMove[],
): StockTimePoint[] {
  const points = touches.flatMap((row) => {
    const atMs = recordedAtMs(row.event.recordedAtIso);
    if (!Number.isFinite(row.event.stockPrice) || !Number.isFinite(atMs)) {
      return [];
    }
    return [
      {
        id: `${row.event.recordedAtIso}:${row.event.touched}:${row.event.stockPrice}`,
        stock: row.event.stockPrice,
        side: row.event.touched,
        marker: touchedSideMarker(row.event.touched),
        levelPrice: touchedLevelPrice(row),
        recordedAtIst: row.event.recordedAtIst,
        recordedAtMs: atMs,
      },
    ];
  });
  return latestTimeCluster(points);
}

export function stockAfterPointLabel(
  point: Pick<StockAfterPoint, "marker" | "levelPrice">,
): string {
  return `${point.marker} ${point.levelPrice.toFixed(2)}`;
}

export function nicePriceRange(values: number[]): { min: number; max: number } {
  if (values.length === 0) {
    return { min: 0, max: 1 };
  }
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  if (rawMin === rawMax) {
    const pad = Math.max(0.05, Math.abs(rawMin) * 0.002);
    return { min: rawMin - pad, max: rawMax + pad };
  }
  const pad = (rawMax - rawMin) * 0.12;
  return { min: rawMin - pad, max: rawMax + pad };
}

export function niceTimeRange(values: number[]): { min: number; max: number } {
  if (values.length === 0) {
    return { min: 0, max: 1 };
  }
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  if (rawMin === rawMax) {
    return { min: rawMin - 30_000, max: rawMax + 30_000 };
  }
  const pad = Math.max(2_000, (rawMax - rawMin) * 0.08);
  return { min: rawMin - pad, max: rawMax + pad };
}

export function chartTicks(min: number, max: number, count: number): number[] {
  const step = (max - min) / count;
  return Array.from({ length: count + 1 }, (_, index) => min + step * index);
}

export function formatIstClock(ms: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}
