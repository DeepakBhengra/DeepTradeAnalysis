import { useMemo, useState, type ReactNode } from "react";

import { useLiveOrderBook } from "../hooks/useLiveOrderBook";
import { useOrderBookFiveMinTrail } from "../hooks/useOrderBookFiveMinTrail";
import { useOrderBookLiveTrail } from "../hooks/useOrderBookLiveTrail";
import { useOrderBookRecorder } from "../hooks/useOrderBookRecorder";
import { useOrderBookTouchReport } from "../hooks/useOrderBookTouchReport";
import {
  ORDER_BOOK_RECORD_INTERVALS,
  type OrderBookRecordInterval,
  type OrderBookSideRow,
  type OrderBookSnapshot,
  type OrderBookTouchEvent,
} from "../types/orderBook";
import {
  ORDER_BOOK_ANALYSIS_WINDOWS,
  analysisWindowLabel,
  directionFromChange,
  formatMoveLabel,
  type FiveMinOrderBookAnalysis,
  type OrderBookAnalysisWindow,
  type PriceMoveDirection,
} from "../utils/orderBookFiveMinAnalysis";
import { highestQuantityBid, highestQuantityOffer } from "../utils/orderBookGraph";
import { formatTouchSideLabel } from "../utils/orderBookTouchReport";
import type { DashboardSeriesPoint } from "../types/dashboard";
import { Deeppro4GraphPanel } from "./Deeppro4GraphPanel";
import { useDeeppro3Lookback } from "../utils/deeppro3Lookback";
import { suggestDeeppro3FromGraphs } from "../utils/deeppro3GraphSuggestion";
import { Deeppro3LookbackSelect } from "./Deeppro3LookbackSelect";
import { OrderBookRecordingChart } from "./OrderBookRecordingChart";
import { OrderBookStockAfterChart } from "./OrderBookStockAfterChart";
import { OrderBookStockTimeChart } from "./OrderBookStockTimeChart";

const ANALYSIS_WINDOW_KEY = "order-book-analysis-window";

function readAnalysisWindow(): OrderBookAnalysisWindow {
  if (typeof sessionStorage === "undefined") {
    return "5m";
  }
  try {
    const stored = sessionStorage.getItem(ANALYSIS_WINDOW_KEY);
    if (
      stored &&
      (ORDER_BOOK_ANALYSIS_WINDOWS as readonly string[]).includes(stored)
    ) {
      return stored as OrderBookAnalysisWindow;
    }
  } catch {
    // private browsing
  }
  return "5m";
}

function persistAnalysisWindow(window: OrderBookAnalysisWindow): void {
  if (typeof sessionStorage === "undefined") {
    return;
  }
  try {
    sessionStorage.setItem(ANALYSIS_WINDOW_KEY, window);
  } catch {
    // quota / private browsing
  }
}

interface OrderBookCardProps {
  symbol: string | null;
  enabled?: boolean;
  series?: DashboardSeriesPoint[];
  bbThresholdPct?: number;
}

function formatIndianQty(value: number): string {
  return value.toLocaleString("en-IN");
}

function SideCells({
  row,
  qtyClass,
  emphasize = false,
}: {
  row: OrderBookSideRow | null;
  qtyClass: string;
  emphasize?: boolean;
}) {
  if (!row) {
    return (
      <>
        <td className="px-2 py-0.5 text-kite-muted">—</td>
        <td className="px-2 py-0.5 text-right text-kite-muted">—</td>
        <td className="px-2 py-0.5 text-right text-kite-muted">—</td>
      </>
    );
  }

  const weight = emphasize ? "text-sm font-bold" : "font-medium";

  return (
    <>
      <td className={`px-2 py-0.5 ${weight} text-kite-text`}>{row.price.toFixed(2)}</td>
      <td className="px-2 py-0.5 text-right text-kite-muted">{row.orders}</td>
      <td
        className={`px-2 py-0.5 text-right ${weight} ${qtyClass}`}
        data-highest-qty={emphasize ? "true" : undefined}
      >
        {formatIndianQty(row.quantity)}
      </td>
    </>
  );
}

export function OrderBookTable({ snapshot }: { snapshot: OrderBookSnapshot }) {
  const highestBid = highestQuantityBid(snapshot);
  const highestOffer = highestQuantityOffer(snapshot);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] border-collapse text-xs tabular-nums">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-kite-muted">
            <th className="px-2 py-1 text-left font-medium text-kite-green">Bid</th>
            <th className="px-2 py-1 text-right font-medium">Orders</th>
            <th className="px-2 py-1 text-right font-medium">Qty</th>
            <th className="px-2 py-1 text-left font-medium text-kite-red">Offer</th>
            <th className="px-2 py-1 text-right font-medium">Orders</th>
            <th className="px-2 py-1 text-right font-medium">Qty</th>
          </tr>
        </thead>
        <tbody>
          {snapshot.rows.map((row, index) => (
            <tr key={`depth-${index}`} className="border-t border-kite-border/60">
              <SideCells
                row={row.bid}
                qtyClass="text-kite-green"
                emphasize={highestBid?.level === index + 1}
              />
              <SideCells
                row={row.offer}
                qtyClass="text-kite-red"
                emphasize={highestOffer?.level === index + 1}
              />
            </tr>
          ))}
          <tr className="border-t border-kite-border text-xs font-medium">
            <td className="px-2 py-1 text-kite-muted">Total</td>
            <td className="px-2 py-1 text-right text-kite-muted">
              {formatIndianQty(snapshot.bidOrders)}
            </td>
            <td className="px-2 py-1 text-right text-kite-green">
              {formatIndianQty(snapshot.buyQuantity)}
            </td>
            <td className="px-2 py-1 text-kite-muted">Total</td>
            <td className="px-2 py-1 text-right text-kite-muted">
              {formatIndianQty(snapshot.offerOrders)}
            </td>
            <td className="px-2 py-1 text-right text-kite-red">
              {formatIndianQty(snapshot.sellQuantity)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function formatPrice(value: number | null): string {
  return value == null || !Number.isFinite(value) ? "—" : value.toFixed(2);
}

function formatSignedChange(value: number | null): string {
  if (value == null || !Number.isFinite(value)) {
    return "—";
  }
  const abs = Math.abs(value).toFixed(2);
  if (value > 0) {
    return `+${abs}`;
  }
  if (value < 0) {
    return `−${abs}`;
  }
  return "0.00";
}

function moveClass(direction: PriceMoveDirection): string {
  if (direction === "up") {
    return "text-kite-green";
  }
  if (direction === "down") {
    return "text-kite-red";
  }
  return "text-kite-muted";
}

const controlClassName =
  "cursor-pointer rounded-sm border border-kite-border bg-kite-bg px-2.5 py-1 text-xs text-kite-text hover:bg-kite-surface disabled:cursor-not-allowed disabled:opacity-50";

export function OrderBookFiveMinAnalysis({
  analysis,
  analysisWindow,
  onWindowChange,
  deeppro3,
  deeppro4,
}: {
  analysis: FiveMinOrderBookAnalysis;
  analysisWindow: OrderBookAnalysisWindow;
  onWindowChange: (window: OrderBookAnalysisWindow) => void;
  deeppro3?: ReactNode;
  deeppro4?: ReactNode;
}) {
  const rows = [...analysis.touches].reverse();
  const windowLabel = analysisWindowLabel(analysisWindow);
  return (
    <div className="mt-3 border-t border-kite-border/60 pt-3">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-[10px] font-medium uppercase tracking-wide text-kite-muted">
          {windowLabel} analysis · highest BID / OFFER
        </h3>
        <label className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-kite-muted">
          Analysis window
          <select
            className={controlClassName}
            value={analysisWindow}
            aria-label="Analysis window"
            onChange={(event) =>
              onWindowChange(event.target.value as OrderBookAnalysisWindow)
            }
          >
            {ORDER_BOOK_ANALYSIS_WINDOWS.map((value) => (
              <option key={value} value={value}>
                {analysisWindowLabel(value)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="m-0 mb-2 text-[10px] text-kite-muted">
        Rolling {windowLabel} of the fattest of 5 bids/offers. A touch is last
        price meeting that level; Move is the next price that leaves it. Graph is
        stock vs after, and stock vs IST time; each point is the touched bid or
        offer.
      </p>
      {deeppro3}
      {deeppro4}
      {analysis.tickCount === 0 ? (
        <p className="m-0 text-xs text-kite-muted">
          Collecting {windowLabel} ticks…
        </p>
      ) : (
        <>
          <div className="mb-2 grid gap-x-4 gap-y-1 text-[10px] tabular-nums sm:grid-cols-2">
            <div>
              Window {analysis.startAtIst ?? "—"} → {analysis.endAtIst ?? "—"} ·{" "}
              {analysis.tickCount} ticks · LTP {formatPrice(analysis.startPrice)}{" "}
              → {formatPrice(analysis.endPrice)} (
              <span className={moveClass(directionFromChange(analysis.netChange))}>
                {formatSignedChange(analysis.netChange)}
              </span>
              )
            </div>
            <div className="text-kite-green">
              Peak highest BID qty{" "}
              {analysis.peakBid
                ? `${formatIndianQty(analysis.peakBid.quantity)} @ ${formatPrice(analysis.peakBid.price)}`
                : "—"}
            </div>
            <div className="text-kite-red">
              Peak highest OFFER qty{" "}
              {analysis.peakOffer
                ? `${formatIndianQty(analysis.peakOffer.quantity)} @ ${formatPrice(analysis.peakOffer.price)}`
                : "—"}
            </div>
            <div>
              After BID touch: {analysis.afterBid.up} up / {analysis.afterBid.down}{" "}
              down
              {" · "}
              After OFFER touch: {analysis.afterOffer.up} up /{" "}
              {analysis.afterOffer.down} down
            </div>
          </div>
          {analysis.touches.length === 0 ? (
            <p className="m-0 text-xs text-kite-muted">
              No touches in this {windowLabel} window.
            </p>
          ) : (
            <>
            <div className="mb-2 grid gap-3 lg:grid-cols-2">
              <OrderBookStockAfterChart touches={analysis.touches} />
              <OrderBookStockTimeChart touches={analysis.touches} />
            </div>
            <div className="max-h-48 overflow-auto">
              <table className="w-full min-w-[48rem] border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wide text-kite-muted">
                    <th className="px-2 py-1 text-left font-medium">Time IST</th>
                    <th className="px-2 py-1 text-left font-medium">Touched</th>
                    <th className="px-2 py-1 text-right font-medium">Stock</th>
                    <th className="px-2 py-1 text-right font-medium text-kite-green">
                      Highest BID
                    </th>
                    <th className="px-2 py-1 text-right font-medium text-kite-red">
                      Highest OFFER
                    </th>
                    <th className="px-2 py-1 text-right font-medium text-kite-green">
                      Total BID
                    </th>
                    <th className="px-2 py-1 text-right font-medium text-kite-red">
                      Total OFFER
                    </th>
                    <th className="px-2 py-1 text-right font-medium">After</th>
                    <th className="px-2 py-1 text-right font-medium">Move</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.event.recordedAtIso}
                      className="border-t border-kite-border/60"
                    >
                      <td className="px-2 py-0.5 text-kite-text">
                        {row.event.recordedAtIst}
                      </td>
                      <td
                        className={`px-2 py-0.5 font-medium ${
                          row.event.touched === "highest_offer"
                            ? "text-kite-red"
                            : "text-kite-green"
                        }`}
                      >
                        {formatTouchSideLabel(row.event.touched)}
                      </td>
                      <td className="px-2 py-0.5 text-right font-medium text-kite-text">
                        {formatPrice(row.event.stockPrice)}
                      </td>
                      <td className="px-2 py-0.5 text-right text-kite-green">
                        {formatPrice(row.event.highestBidPrice)} ×{" "}
                        {row.event.highestBidQty == null
                          ? "—"
                          : formatIndianQty(row.event.highestBidQty)}
                      </td>
                      <td className="px-2 py-0.5 text-right text-kite-red">
                        {formatPrice(row.event.highestOfferPrice)} ×{" "}
                        {row.event.highestOfferQty == null
                          ? "—"
                          : formatIndianQty(row.event.highestOfferQty)}
                      </td>
                      <td className="px-2 py-0.5 text-right text-kite-green">
                        {formatIndianQty(row.event.totalBidQty)}
                      </td>
                      <td className="px-2 py-0.5 text-right text-kite-red">
                        {formatIndianQty(row.event.totalOfferQty)}
                      </td>
                      <td className="px-2 py-0.5 text-right text-kite-text">
                        {formatPrice(row.afterPrice)}
                      </td>
                      <td
                        className={`px-2 py-0.5 text-right font-medium ${moveClass(row.direction)}`}
                      >
                        {formatMoveLabel(row.direction)}
                        {row.change != null ? ` ${formatSignedChange(row.change)}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </>
      )}
    </div>
  );
}


export function OrderBookTouchReportTable({
  events,
}: {
  events: OrderBookTouchEvent[];
}) {
  const rows = [...events].reverse();
  return (
    <div className="mt-3 border-t border-kite-border/60 pt-3">
      <h3 className="m-0 mb-1 text-[10px] font-medium uppercase tracking-wide text-kite-muted">
        Stock price touches · highest BID / OFFER
      </h3>
      <p className="m-0 mb-2 text-[10px] text-kite-muted">
        Logged when last price meets the fattest of the 5 bids or 5 offers. Totals
        are the full book at that instant.
      </p>
      {events.length === 0 ? (
        <p className="m-0 text-xs text-kite-muted">
          No touches yet — last price has not met the highest-qty bid or offer.
        </p>
      ) : (
        <div className="max-h-48 overflow-auto">
          <table className="w-full min-w-[40rem] border-collapse text-xs tabular-nums">
            <thead>
              <tr className="text-[10px] uppercase tracking-wide text-kite-muted">
                <th className="px-2 py-1 text-left font-medium">Time IST</th>
                <th className="px-2 py-1 text-left font-medium">Touched</th>
                <th className="px-2 py-1 text-right font-medium">Stock</th>
                <th className="px-2 py-1 text-right font-medium text-kite-green">
                  Highest BID
                </th>
                <th className="px-2 py-1 text-right font-medium text-kite-red">
                  Highest OFFER
                </th>
                <th className="px-2 py-1 text-right font-medium text-kite-green">
                  Total BID
                </th>
                <th className="px-2 py-1 text-right font-medium text-kite-red">
                  Total OFFER
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((event) => (
                <tr
                  key={event.recordedAtIso}
                  className="border-t border-kite-border/60"
                >
                  <td className="px-2 py-0.5 text-kite-text">{event.recordedAtIst}</td>
                  <td
                    className={`px-2 py-0.5 font-medium ${
                      event.touched === "highest_offer"
                        ? "text-kite-red"
                        : "text-kite-green"
                    }`}
                  >
                    {formatTouchSideLabel(event.touched)}
                  </td>
                  <td className="px-2 py-0.5 text-right font-medium text-kite-text">
                    {formatPrice(event.stockPrice)}
                  </td>
                  <td className="px-2 py-0.5 text-right text-kite-green">
                    {formatPrice(event.highestBidPrice)} ×{" "}
                    {event.highestBidQty == null
                      ? "—"
                      : formatIndianQty(event.highestBidQty)}
                  </td>
                  <td className="px-2 py-0.5 text-right text-kite-red">
                    {formatPrice(event.highestOfferPrice)} ×{" "}
                    {event.highestOfferQty == null
                      ? "—"
                      : formatIndianQty(event.highestOfferQty)}
                  </td>
                  <td className="px-2 py-0.5 text-right text-kite-green">
                    {formatIndianQty(event.totalBidQty)}
                  </td>
                  <td className="px-2 py-0.5 text-right text-kite-red">
                    {formatIndianQty(event.totalOfferQty)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Deeppro3GraphPanel({
  samples,
  series,
  bbThresholdPct,
}: {
  samples: ReturnType<typeof useOrderBookFiveMinTrail>["samples"];
  series: DashboardSeriesPoint[];
  bbThresholdPct?: number;
}) {
  const [watch, setWatch] = useDeeppro3Lookback();
  const suggestion = useMemo(
    () =>
      suggestDeeppro3FromGraphs({
        samples,
        watchMinutes: watch,
        series,
        bbThresholdPct,
      }),
    [samples, watch, series, bbThresholdPct],
  );
  const sideClass =
    suggestion.side === "BUY"
      ? "text-kite-green"
      : suggestion.side === "SELL"
        ? "text-kite-red"
        : "text-kite-text";
  const path = suggestion.climbing
    ? "climbing"
    : suggestion.falling
      ? "falling"
      : "flat";
  return (
    <div className="mb-2 border border-kite-border bg-kite-bg p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] font-medium uppercase tracking-wide text-kite-muted">
            Deeppro3
          </span>
          <span className={`text-sm font-semibold ${sideClass}`}>
            {suggestion.side ?? "Watching"}
          </span>
        </div>
        <Deeppro3LookbackSelect
          id="orderbook-deeppro3-window"
          value={watch}
          onChange={setWatch}
        />
      </div>
      <p className="m-0 mt-1 text-[11px] text-kite-muted">{suggestion.status}</p>
      <p className="m-0 mt-1 text-[11px] tabular-nums text-kite-text">
        stock-vs-after BID {suggestion.stockAfter.bid} / OFFER{" "}
        {suggestion.stockAfter.offer}
        {" · "}
        stock-vs-time {path} BID {suggestion.stockTime.bid} / OFFER{" "}
        {suggestion.stockTime.offer}
        {" · "}
        BB last hour upper {suggestion.bb.upper} / lower {suggestion.bb.lower}
        {suggestion.bb.ready ? "" : " (waiting)"}
      </p>
    </div>
  );
}

export function OrderBookCard({
  symbol,
  enabled = true,
  series = [],
  bbThresholdPct,
}: OrderBookCardProps) {
  const [analysisWindow, setAnalysisWindow] = useState(readAnalysisWindow);
  const { data, loading, error } = useLiveOrderBook(symbol, enabled);
  const recorder = useOrderBookRecorder(symbol, data);
  const liveSamples = useOrderBookLiveTrail(data, recorder.interval, symbol);
  const touchReport = useOrderBookTouchReport(data, symbol);
  const fiveMin = useOrderBookFiveMinTrail(data, symbol, analysisWindow);

  const handleAnalysisWindow = (next: OrderBookAnalysisWindow) => {
    setAnalysisWindow(next);
    persistAnalysisWindow(next);
  };

  return (
    <section className="border border-kite-border bg-kite-surface p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-xs font-medium uppercase tracking-wide text-kite-muted">
          Live order book
        </h2>
        {data ? (
          <div className="flex flex-wrap gap-3 text-[10px] tabular-nums text-kite-muted">
            <span>{data.symbol}</span>
            <span>
              LTP{" "}
              <span className="font-medium text-kite-text">
                {data.lastPrice.toFixed(2)}
              </span>
            </span>
            <span>5-level Kite depth · 1s live graph</span>
          </div>
        ) : null}
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-kite-muted">
          Live window
          <select
            className={controlClassName}
            value={recorder.interval}
            disabled={recorder.recording}
            onChange={(event) =>
              recorder.setRecordInterval(event.target.value as OrderBookRecordInterval)
            }
          >
            {ORDER_BOOK_RECORD_INTERVALS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={controlClassName}
          disabled={!symbol || recorder.recording}
          onClick={recorder.start}
        >
          Start recording
        </button>
        <button
          type="button"
          className={controlClassName}
          disabled={!recorder.recording}
          onClick={recorder.stop}
        >
          Stop recording
        </button>
        <button
          type="button"
          className={controlClassName}
          disabled={recorder.samples.length === 0}
          onClick={recorder.download}
        >
          Download XLS
        </button>
        <button
          type="button"
          className={controlClassName}
          disabled={touchReport.events.length === 0}
          onClick={touchReport.download}
        >
          Download touch report
        </button>
        <button
          type="button"
          className={controlClassName}
          disabled={fiveMin.analysis.tickCount === 0}
          onClick={fiveMin.download}
        >
          Download analysis
        </button>
        <span
          className={`inline-flex items-center gap-1.5 text-[10px] ${
            recorder.recording ? "font-medium text-kite-red" : "text-kite-muted"
          }`}
          role="status"
          aria-label={
            recorder.recording ? "Recording in progress" : "Recording stopped"
          }
        >
          {recorder.recording ? (
            <span className="relative inline-flex h-2.5 w-2.5" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-kite-red opacity-70" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-kite-red" />
            </span>
          ) : null}
          {recorder.recording ? "Recording" : "Stopped"}
          {` · ${liveSamples.length} live tick${liveSamples.length === 1 ? "" : "s"}`}
          {recorder.samples.length > 0
            ? ` · ${recorder.samples.length} recorded`
            : ""}
          {` · ${touchReport.events.length} touch${
            touchReport.events.length === 1 ? "" : "es"
          }`}
          {` · ${fiveMin.analysis.tickCount} in ${analysisWindow}`}
        </span>
      </div>
      {recorder.error ? (
        <p className="mb-2 text-xs text-kite-red">{recorder.error}</p>
      ) : null}

      {!symbol ? (
        <p className="m-0 text-xs text-kite-muted">Load a symbol to fetch live bid / offer.</p>
      ) : loading && !data ? (
        <p className="m-0 text-xs text-kite-muted">Fetching live bid / offer from Kite…</p>
      ) : error && !data ? (
        <p className="m-0 text-xs text-kite-red">{error}</p>
      ) : data && data.rows.length === 0 ? (
        <p className="m-0 text-xs text-kite-muted">
          Kite returned no 5-level depth for {data.symbol}.
        </p>
      ) : data ? (
        <>
          {error ? (
            <p className="mb-2 text-xs text-kite-red">{error}</p>
          ) : null}
          <OrderBookTable snapshot={data} />
        </>
      ) : (
        <p className="m-0 text-xs text-kite-muted">
          Live bid / offer is available when Kite is connected.
        </p>
      )}

      {liveSamples.length > 0 ? (
        <OrderBookRecordingChart samples={liveSamples} live />
      ) : data ? (
        <p className="mt-3 mb-0 border-t border-kite-border/60 pt-3 text-[10px] uppercase tracking-wide text-kite-muted">
          Live graph starting…
        </p>
      ) : null}

      {data || fiveMin.analysis.tickCount > 0 ? (
        <OrderBookFiveMinAnalysis
          analysis={fiveMin.analysis}
          analysisWindow={analysisWindow}
          onWindowChange={handleAnalysisWindow}
          deeppro3={
            <Deeppro3GraphPanel
              samples={fiveMin.samples}
              series={series}
              bbThresholdPct={bbThresholdPct}
            />
          }
          deeppro4={<Deeppro4GraphPanel samples={fiveMin.samples} />}
        />
      ) : null}

      {data || touchReport.events.length > 0 ? (
        <OrderBookTouchReportTable events={touchReport.events} />
      ) : null}
    </section>
  );
}
