import { useMemo } from "react";

import type { FiveMinTouchMove } from "../utils/orderBookFiveMinAnalysis";
import {
  buildStockAfterPoints,
  stockAfterPointLabel,
  type StockAfterPoint,
} from "../utils/orderBookStockAfterGraph";

const WIDTH = 640;
const HEIGHT = 260;
const PAD = { top: 18, right: 88, bottom: 36, left: 48 };

function niceRange(values: number[]): { min: number; max: number } {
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

function ticks(min: number, max: number, count: number): number[] {
  const step = (max - min) / count;
  return Array.from({ length: count + 1 }, (_, index) => min + step * index);
}

function markerClass(point: StockAfterPoint): string {
  if (point.marker === "OFFER") {
    return "fill-[#DF514C]";
  }
  if (point.marker === "BID") {
    return "fill-[#4CAF50]";
  }
  return "fill-[#2196F3]";
}

function labelClass(point: StockAfterPoint): string {
  if (point.marker === "OFFER") {
    return "fill-kite-red";
  }
  if (point.marker === "BID") {
    return "fill-kite-green";
  }
  return "fill-kite-blue";
}

export function OrderBookStockAfterChart({
  touches,
}: {
  touches: FiveMinTouchMove[];
}) {
  const points = useMemo(() => buildStockAfterPoints(touches), [touches]);
  const chart = useMemo(() => {
    const innerWidth = WIDTH - PAD.left - PAD.right;
    const innerHeight = HEIGHT - PAD.top - PAD.bottom;
    const xRange = niceRange(points.map((point) => point.stock));
    const yRange = niceRange(points.map((point) => point.after));
    const xScale = (value: number) =>
      PAD.left + ((value - xRange.min) / (xRange.max - xRange.min)) * innerWidth;
    const yScale = (value: number) =>
      PAD.top +
      innerHeight -
      ((value - yRange.min) / (yRange.max - yRange.min)) * innerHeight;
    return { innerWidth, innerHeight, xRange, yRange, xScale, yScale };
  }, [points]);

  if (points.length === 0) {
    return null;
  }

  const { xRange, yRange, xScale, yScale } = chart;
  const diagonalStart = Math.max(xRange.min, yRange.min);
  const diagonalEnd = Math.min(xRange.max, yRange.max);

  return (
    <div className="mb-2">
      <p className="m-0 mb-1 text-[10px] uppercase tracking-wide text-kite-muted">
        Stock (x) vs after (y) · point is the touched BID / OFFER
      </p>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-[260px] w-full max-w-3xl"
        role="img"
        aria-label="Stock price versus price after each highest-qty bid or offer touch"
      >
        <rect
          x={PAD.left}
          y={PAD.top}
          width={chart.innerWidth}
          height={chart.innerHeight}
          className="fill-kite-bg/40 stroke-kite-border"
          strokeWidth="1"
        />
        {ticks(xRange.min, xRange.max, 4).map((tick) => (
          <g key={`x-${tick}`}>
            <line
              x1={xScale(tick)}
              x2={xScale(tick)}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
              className="stroke-kite-border/70"
              strokeWidth="1"
            />
            <text
              x={xScale(tick)}
              y={HEIGHT - 14}
              textAnchor="middle"
              className="fill-kite-muted text-[9px]"
            >
              {tick.toFixed(2)}
            </text>
          </g>
        ))}
        {ticks(yRange.min, yRange.max, 4).map((tick) => (
          <g key={`y-${tick}`}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={yScale(tick)}
              y2={yScale(tick)}
              className="stroke-kite-border/70"
              strokeWidth="1"
            />
            <text
              x={PAD.left - 6}
              y={yScale(tick) + 3}
              textAnchor="end"
              className="fill-kite-muted text-[9px]"
            >
              {tick.toFixed(2)}
            </text>
          </g>
        ))}
        <line
          x1={xScale(diagonalStart)}
          y1={yScale(diagonalStart)}
          x2={xScale(diagonalEnd)}
          y2={yScale(diagonalEnd)}
          className="stroke-kite-muted/50"
          strokeDasharray="4 3"
          strokeWidth="1"
        />
        {points.map((point, index) => {
          const x = xScale(point.stock);
          const y = yScale(point.after);
          const labelAbove = point.marker !== "BID" || index % 2 === 0;
          return (
            <g key={point.id}>
              <circle cx={x} cy={y} r={5} className={markerClass(point)} />
              <text
                x={x + 8}
                y={y + (labelAbove ? -8 : 14)}
                className={`${labelClass(point)} text-[9px] font-medium`}
              >
                {stockAfterPointLabel(point)}
              </text>
              <title>
                {`${point.recordedAtIst} · Stock ${point.stock.toFixed(2)} → After ${point.after.toFixed(2)} · ${stockAfterPointLabel(point)}`}
              </title>
            </g>
          );
        })}
        <text
          x={PAD.left + chart.innerWidth / 2}
          y={HEIGHT - 2}
          textAnchor="middle"
          className="fill-kite-muted text-[10px] uppercase tracking-wide"
        >
          Stock
        </text>
        <text
          x={14}
          y={PAD.top + chart.innerHeight / 2}
          textAnchor="middle"
          className="fill-kite-muted text-[10px] uppercase tracking-wide"
          transform={`rotate(-90 14 ${PAD.top + chart.innerHeight / 2})`}
        >
          After
        </text>
      </svg>
    </div>
  );
}
