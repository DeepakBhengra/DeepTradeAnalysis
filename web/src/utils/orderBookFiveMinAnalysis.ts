import type {
  OrderBookRecordingSample,
  OrderBookTouchEvent,
} from "../types/orderBook";
import { todayIstDateKey } from "./istTime";
import { highestQuantityBid, highestQuantityOffer } from "./orderBookGraph";
import {
  EMPTY_ORDER_BOOK_TOUCH_REPORT,
  formatTouchSideLabel,
  pricesTouch,
  reduceOrderBookTouchReport,
} from "./orderBookTouchReport";
import { trimOrderBookLiveTrail } from "./orderBookRecording";

export const ORDER_BOOK_ANALYSIS_WINDOWS = ["5m", "10m", "15m", "30m"] as const;
export type OrderBookAnalysisWindow = (typeof ORDER_BOOK_ANALYSIS_WINDOWS)[number];

export const ORDER_BOOK_ANALYSIS_DURATION_MS: Record<OrderBookAnalysisWindow, number> =
  {
    "5m": 5 * 60_000,
    "10m": 10 * 60_000,
    "15m": 15 * 60_000,
    "30m": 30 * 60_000,
  };

/** Keep up to 30 minutes of 1s ticks so the window selector can look back. */
export const ORDER_BOOK_ANALYSIS_MAX_SAMPLES = 30 * 60;

export const ORDER_BOOK_FIVE_MIN_MS = ORDER_BOOK_ANALYSIS_DURATION_MS["5m"];
export const ORDER_BOOK_FIVE_MIN_MAX_SAMPLES = ORDER_BOOK_ANALYSIS_MAX_SAMPLES;

export type PriceMoveDirection = "up" | "down" | "flat" | "waiting";

export interface PeakHighestQty {
  quantity: number;
  price: number;
  recordedAtIst: string;
  recordedAtIso: string;
}

export interface FiveMinTouchMove {
  event: OrderBookTouchEvent;
  afterPrice: number | null;
  afterAtIst: string | null;
  change: number | null;
  direction: PriceMoveDirection;
}

export interface FiveMinOrderBookAnalysis {
  window: OrderBookAnalysisWindow;
  symbol: string | null;
  tickCount: number;
  startAtIst: string | null;
  endAtIst: string | null;
  startPrice: number | null;
  endPrice: number | null;
  netChange: number | null;
  peakBid: PeakHighestQty | null;
  peakOffer: PeakHighestQty | null;
  touches: FiveMinTouchMove[];
  afterBid: { up: number; down: number; flat: number; waiting: number };
  afterOffer: { up: number; down: number; flat: number; waiting: number };
}

function emptyOutcome(): FiveMinOrderBookAnalysis["afterBid"] {
  return { up: 0, down: 0, flat: 0, waiting: 0 };
}

function pricePaise(value: number): number {
  return Math.round(Number(value) * 100);
}

function paiseDelta(from: number, to: number): number {
  return pricePaise(to) - pricePaise(from);
}

export function directionFromChange(change: number | null): PriceMoveDirection {
  if (change == null) {
    return "waiting";
  }
  if (change > 0) {
    return "up";
  }
  if (change < 0) {
    return "down";
  }
  return "flat";
}

export function formatMoveLabel(direction: PriceMoveDirection): string {
  if (direction === "up") {
    return "Up";
  }
  if (direction === "down") {
    return "Down";
  }
  if (direction === "flat") {
    return "Flat";
  }
  return "Waiting";
}

function firstPriceMoveAfter(
  samples: OrderBookRecordingSample[],
  fromIndex: number,
  touchPrice: number,
): { price: number; recordedAtIst: string } | null {
  for (let index = fromIndex + 1; index < samples.length; index++) {
    const sample = samples[index];
    if (!pricesTouch(sample.snapshot.lastPrice, touchPrice)) {
      return {
        price: sample.snapshot.lastPrice,
        recordedAtIst: sample.recordedAtIst,
      };
    }
  }
  return null;
}

function tallyOutcome(
  bucket: FiveMinOrderBookAnalysis["afterBid"],
  direction: PriceMoveDirection,
): void {
  bucket[direction] += 1;
}

export function analysisWindowLabel(window: OrderBookAnalysisWindow): string {
  return window.replace("m", " min");
}

export function trimAnalysisBuffer(
  samples: OrderBookRecordingSample[],
  nowMs: number = Date.now(),
): OrderBookRecordingSample[] {
  return trimOrderBookLiveTrail(
    samples,
    ORDER_BOOK_ANALYSIS_DURATION_MS["30m"],
    nowMs,
    ORDER_BOOK_ANALYSIS_MAX_SAMPLES,
  );
}

export function trimFiveMinuteSamples(
  samples: OrderBookRecordingSample[],
  nowMs: number = Date.now(),
  windowMs: number = ORDER_BOOK_FIVE_MIN_MS,
): OrderBookRecordingSample[] {
  return trimOrderBookLiveTrail(
    samples,
    windowMs,
    nowMs,
    ORDER_BOOK_ANALYSIS_MAX_SAMPLES,
  );
}

export function analyzeFiveMinuteOrderBook(
  samples: OrderBookRecordingSample[],
  nowMs: number = Date.now(),
  window: OrderBookAnalysisWindow = "5m",
  durationMs?: number,
): FiveMinOrderBookAnalysis {
  const windowMs = durationMs ?? ORDER_BOOK_ANALYSIS_DURATION_MS[window];
  const windowSamples = trimFiveMinuteSamples(samples, nowMs, windowMs);
  const empty: FiveMinOrderBookAnalysis = {
    window,
    symbol: windowSamples[0]?.snapshot.symbol ?? null,
    tickCount: windowSamples.length,
    startAtIst: windowSamples[0]?.recordedAtIst ?? null,
    endAtIst: windowSamples.at(-1)?.recordedAtIst ?? null,
    startPrice: windowSamples[0]?.snapshot.lastPrice ?? null,
    endPrice: windowSamples.at(-1)?.snapshot.lastPrice ?? null,
    netChange: null,
    peakBid: null,
    peakOffer: null,
    touches: [],
    afterBid: emptyOutcome(),
    afterOffer: emptyOutcome(),
  };

  if (windowSamples.length === 0) {
    return empty;
  }

  empty.netChange =
    empty.startPrice == null || empty.endPrice == null
      ? null
      : paiseDelta(empty.startPrice, empty.endPrice) / 100;

  let touchState = EMPTY_ORDER_BOOK_TOUCH_REPORT;
  const touches: FiveMinTouchMove[] = [];

  for (let index = 0; index < windowSamples.length; index++) {
    const sample = windowSamples[index];
    const { snapshot } = sample;
    const highestBid = highestQuantityBid(snapshot);
    const highestOffer = highestQuantityOffer(snapshot);

    if (highestBid && (!empty.peakBid || highestBid.quantity > empty.peakBid.quantity)) {
      empty.peakBid = {
        quantity: highestBid.quantity,
        price: highestBid.price,
        recordedAtIst: sample.recordedAtIst,
        recordedAtIso: sample.recordedAtIso,
      };
    }
    if (
      highestOffer &&
      (!empty.peakOffer || highestOffer.quantity > empty.peakOffer.quantity)
    ) {
      empty.peakOffer = {
        quantity: highestOffer.quantity,
        price: highestOffer.price,
        recordedAtIst: sample.recordedAtIst,
        recordedAtIso: sample.recordedAtIso,
      };
    }

    const nextState = reduceOrderBookTouchReport(
      touchState,
      snapshot,
      new Date(sample.recordedAtIso),
    );
    if (nextState.events.length > touchState.events.length) {
      const event = nextState.events[nextState.events.length - 1];
      const move = firstPriceMoveAfter(windowSamples, index, event.stockPrice);
      const change = move ? paiseDelta(event.stockPrice, move.price) / 100 : null;
      const direction = directionFromChange(change);
      const row: FiveMinTouchMove = {
        event,
        afterPrice: move?.price ?? null,
        afterAtIst: move?.recordedAtIst ?? null,
        change,
        direction,
      };
      touches.push(row);
      if (event.touched === "highest_offer") {
        tallyOutcome(empty.afterOffer, direction);
      } else if (event.touched === "highest_bid") {
        tallyOutcome(empty.afterBid, direction);
      } else {
        tallyOutcome(empty.afterBid, direction);
        tallyOutcome(empty.afterOffer, direction);
      }
    }
    touchState = nextState;
  }

  empty.touches = touches;
  return empty;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function xmlStringCell(value: string): string {
  return `<Cell><Data ss:Type="String">${escapeXml(value)}</Data></Cell>`;
}

function xmlNumberCell(value: number | null): string {
  if (value == null || !Number.isFinite(value)) {
    return `<Cell><Data ss:Type="String"></Data></Cell>`;
  }
  return `<Cell><Data ss:Type="Number">${value}</Data></Cell>`;
}

function xmlRow(cells: string[]): string {
  return `<Row>${cells.join("")}</Row>`;
}

function analysisHeaders(): string[] {
  return [
    "Time IST",
    "Touched",
    "Stock price",
    "Highest BID price",
    "Highest BID qty",
    "Highest OFFER price",
    "Highest OFFER qty",
    "Total BID qty",
    "Total OFFER qty",
    "Price after",
    "After time IST",
    "Move",
    "Change",
    "Symbol",
  ];
}

function touchCells(row: FiveMinTouchMove): string[] {
  const { event } = row;
  return [
    xmlStringCell(event.recordedAtIst),
    xmlStringCell(formatTouchSideLabel(event.touched)),
    xmlNumberCell(event.stockPrice),
    xmlNumberCell(event.highestBidPrice),
    xmlNumberCell(event.highestBidQty),
    xmlNumberCell(event.highestOfferPrice),
    xmlNumberCell(event.highestOfferQty),
    xmlNumberCell(event.totalBidQty),
    xmlNumberCell(event.totalOfferQty),
    xmlNumberCell(row.afterPrice),
    xmlStringCell(row.afterAtIst ?? ""),
    xmlStringCell(formatMoveLabel(row.direction)),
    xmlNumberCell(row.change),
    xmlStringCell(event.symbol),
  ];
}

export function buildFiveMinAnalysisWorkbookXml(
  analysis: FiveMinOrderBookAnalysis,
): string {
  const summaryRows = [
    xmlRow(["Field", "Value"].map(xmlStringCell)),
    xmlRow([xmlStringCell("Symbol"), xmlStringCell(analysis.symbol ?? "")]),
    xmlRow([xmlStringCell("Window start IST"), xmlStringCell(analysis.startAtIst ?? "")]),
    xmlRow([xmlStringCell("Window end IST"), xmlStringCell(analysis.endAtIst ?? "")]),
    xmlRow([xmlStringCell("Ticks"), xmlNumberCell(analysis.tickCount)]),
    xmlRow([xmlStringCell("Start stock price"), xmlNumberCell(analysis.startPrice)]),
    xmlRow([xmlStringCell("End stock price"), xmlNumberCell(analysis.endPrice)]),
    xmlRow([xmlStringCell("Net change"), xmlNumberCell(analysis.netChange)]),
    xmlRow([
      xmlStringCell("Peak highest BID qty"),
      xmlNumberCell(analysis.peakBid?.quantity ?? null),
    ]),
    xmlRow([
      xmlStringCell("Peak highest BID price"),
      xmlNumberCell(analysis.peakBid?.price ?? null),
    ]),
    xmlRow([
      xmlStringCell("Peak highest BID time IST"),
      xmlStringCell(analysis.peakBid?.recordedAtIst ?? ""),
    ]),
    xmlRow([
      xmlStringCell("Peak highest OFFER qty"),
      xmlNumberCell(analysis.peakOffer?.quantity ?? null),
    ]),
    xmlRow([
      xmlStringCell("Peak highest OFFER price"),
      xmlNumberCell(analysis.peakOffer?.price ?? null),
    ]),
    xmlRow([
      xmlStringCell("Peak highest OFFER time IST"),
      xmlStringCell(analysis.peakOffer?.recordedAtIst ?? ""),
    ]),
    xmlRow([
      xmlStringCell("After BID touch up/down/flat"),
      xmlStringCell(
        `${analysis.afterBid.up} up / ${analysis.afterBid.down} down / ${analysis.afterBid.flat} flat`,
      ),
    ]),
    xmlRow([
      xmlStringCell("After OFFER touch up/down/flat"),
      xmlStringCell(
        `${analysis.afterOffer.up} up / ${analysis.afterOffer.down} down / ${analysis.afterOffer.flat} flat`,
      ),
    ]),
  ];
  const touchRows = [
    xmlRow(analysisHeaders().map(xmlStringCell)),
    ...analysis.touches.map((row) => xmlRow(touchCells(row))),
  ];
  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Worksheet ss:Name="${escapeXml(analysisWindowFilePart(analysis.window))} summary">
  <Table>
${summaryRows.map((row) => `   ${row}`).join("\n")}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Touches">
  <Table>
${touchRows.map((row) => `   ${row}`).join("\n")}
  </Table>
 </Worksheet>
</Workbook>
`;
}

function analysisWindowFilePart(window: OrderBookAnalysisWindow): string {
  return `${window.slice(0, -1)}min`;
}

function sanitizeFilenamePart(value: string): string {
  return (
    value
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^a-zA-Z0-9._-]/g, "")
      .replace(/-+/g, "-")
      .replace(/^\.+|\.+$/g, "") || "na"
  );
}

export function buildFiveMinAnalysisFilename(
  analysis: FiveMinOrderBookAnalysis,
  now: Date = new Date(),
): string {
  const symbol = sanitizeFilenamePart(
    analysis.symbol?.replace(":", "-") ?? "order-book",
  );
  return `order-book-${analysisWindowFilePart(analysis.window)}-analysis_${symbol}_${todayIstDateKey(now)}.xls`;
}

export function downloadFiveMinAnalysisXls(
  analysis: FiveMinOrderBookAnalysis,
): void {
  if (analysis.tickCount === 0) {
    return;
  }
  const xml = buildFiveMinAnalysisWorkbookXml(analysis);
  const blob = new Blob([xml], {
    type: "application/vnd.ms-excel;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = buildFiveMinAnalysisFilename(analysis);
  anchor.click();
  URL.revokeObjectURL(url);
}
