import type { OrderBookTouchSide } from "../types/orderBook";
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

export function buildStockAfterPoints(
  touches: FiveMinTouchMove[],
): StockAfterPoint[] {
  return touches.flatMap((row) => {
    if (row.afterPrice == null || !Number.isFinite(row.afterPrice)) {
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
      },
    ];
  });
}

export function stockAfterPointLabel(point: StockAfterPoint): string {
  return `${point.marker} ${point.levelPrice.toFixed(2)}`;
}
