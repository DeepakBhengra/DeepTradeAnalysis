import { useEffect, useRef, useState } from "react";

import { fetchBbProximity } from "../api/client";
import type { BbProximityReport } from "../types/dashboard";
import {
  BB_PROXIMITY_LIVE_POLL_MS,
  BB_PROXIMITY_MINUTES,
  parseBbProximityMinutes,
  readStoredBbProximityMinutes,
  writeStoredBbProximityMinutes,
  type BbProximityMinutes,
} from "../utils/bbProximityInterval";
import { todayIstDateKey } from "../utils/istTime";

interface BbProximityCardProps {
  bbProximity: BbProximityReport | null | undefined;
  analysisDate?: string | null;
  symbol?: string | null;
  /** Simulation clock. Later candles stay out of a 5m or 10m scan. */
  throughTimeIst?: string | null;
  /** False while this dashboard tab is in the background. Rows stay; the live reload pauses. */
  active?: boolean;
}

function formatGap(match: BbProximityReport["topMatches"][number]): string {
  if (match.matchType === "crossed") {
    return `crossed by ${match.gapPct.toFixed(3)}%`;
  }
  return `gap ${match.gapPct.toFixed(3)}%`;
}

function MatchList({
  title,
  matches,
  priceLabel,
  minutesLabel,
}: {
  title: string;
  matches: BbProximityReport["topMatches"];
  priceLabel: "High" | "Low";
  minutesLabel: string;
}) {
  if (matches.length === 0) {
    return (
      <div>
        <p className="m-0 text-[10px] uppercase tracking-wide text-kite-muted">{title}</p>
        <p className="mt-1 mb-0 text-xs text-kite-muted">
          No matching {minutesLabel} candles.
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="m-0 text-[10px] uppercase tracking-wide text-kite-muted">{title}</p>
      <ul className="m-0 mt-1 list-none divide-y divide-kite-border p-0">
        {matches.map((match) => (
          <li key={`${title}-${match.timeIst}-${match.matchType}`} className="py-1.5">
            <p className="m-0 text-xs font-medium text-kite-text">
              {match.timeIst} IST
              <span
                className={`ml-1.5 rounded-sm px-1 py-0.5 text-[9px] font-semibold uppercase ${
                  match.candleColor === "green"
                    ? "bg-kite-green/10 text-kite-green"
                    : "bg-kite-red/10 text-kite-red"
                }`}
              >
                {match.candleColor}
              </span>
              <span
                className={`ml-1.5 rounded-sm px-1 py-0.5 text-[9px] font-semibold uppercase ${
                  match.matchType === "crossed"
                    ? "bg-kite-red/10 text-kite-red"
                    : "bg-kite-green/10 text-kite-green"
                }`}
              >
                {match.matchType}
              </span>
              {match.isSessionExtreme && (
                <span className="ml-1.5 rounded-sm bg-kite-surface px-1 py-0.5 text-[9px] font-semibold uppercase text-kite-muted">
                  Session {priceLabel.toLowerCase()}
                </span>
              )}
            </p>
            <p className="mt-0.5 mb-0 text-[10px] tabular-nums text-kite-muted">
              High {match.high.toFixed(2)} · BB Upper {match.bbUpper.toFixed(2)}
              {priceLabel === "High" && <> · {formatGap(match)}</>}
            </p>
            <p className="mt-0.5 mb-0 text-[10px] tabular-nums text-kite-muted">
              Low {match.low.toFixed(2)} · BB Lower {match.bbLower.toFixed(2)}
              {priceLabel === "Low" && <> · {formatGap(match)}</>}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function symbolForRequest(symbol: string | null | undefined): string | null {
  if (symbol == null || symbol.trim() === "") {
    return null;
  }
  return symbol.replace(/^NSE:/i, "");
}

export function BbProximityCard({
  bbProximity,
  analysisDate,
  symbol,
  throughTimeIst,
  active = true,
}: BbProximityCardProps) {
  const [minutes, setMinutes] = useState<BbProximityMinutes>(readStoredBbProximityMinutes);
  const [remote, setRemote] = useState<BbProximityReport | null>(null);
  const [loadingInterval, setLoadingInterval] = useState(false);
  const [intervalError, setIntervalError] = useState<string | null>(null);
  const loadedKeyRef = useRef<string | null>(null);
  const requestSymbol = symbolForRequest(symbol);
  const minutesLabel = `${minutes}m`;
  const liveSession =
    (throughTimeIst == null || throughTimeIst.length === 0) &&
    (analysisDate == null || analysisDate === todayIstDateKey());

  useEffect(() => {
    const requestKey = `${requestSymbol ?? ""}|${analysisDate ?? ""}|${minutes}|${throughTimeIst ?? ""}`;

    if (requestSymbol == null || (minutes === 15 && !liveSession)) {
      loadedKeyRef.current = null;
      setRemote(null);
      setIntervalError(null);
      setLoadingInterval(false);
      return;
    }

    let cancelled = false;
    let inFlight = false;
    const sameRequest = loadedKeyRef.current === requestKey;

    if (!sameRequest) {
      setIntervalError(null);
      setRemote(null);
      if (minutes !== 15) {
        setLoadingInterval(true);
      }
    }

    const load = (initial: boolean) => {
      if (
        inFlight ||
        (typeof document !== "undefined" && document.visibilityState === "hidden" && !initial)
      ) {
        return;
      }
      inFlight = true;
      void fetchBbProximity({
        symbol: requestSymbol,
        analysisDate,
        minutes,
        throughTimeIst,
      })
        .then((next) => {
          if (!cancelled) {
            loadedKeyRef.current = requestKey;
            setRemote(next);
            setIntervalError(null);
          }
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setIntervalError(error instanceof Error ? error.message : String(error));
            if (initial) {
              setRemote(null);
            }
          }
        })
        .finally(() => {
          inFlight = false;
          if (!cancelled && initial) {
            setLoadingInterval(false);
          }
        });
    };

    if (!active) {
      return () => {
        cancelled = true;
      };
    }

    load(!sameRequest);

    if (!liveSession) {
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setInterval(() => {
      load(false);
    }, BB_PROXIMITY_LIVE_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        load(false);
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, analysisDate, liveSession, minutes, requestSymbol, throughTimeIst]);

  const report = minutes === 15 && remote == null ? bbProximity : remote;
  const crossedTop = report?.topMatches.filter((match) => match.matchType === "crossed").length ?? 0;
  const crossedBottom =
    report?.bottomMatches.filter((match) => match.matchType === "crossed").length ?? 0;

  const onMinutesChange = (value: string) => {
    const next = parseBbProximityMinutes(value);
    setMinutes(next);
    writeStoredBbProximityMinutes(next);
  };

  return (
    <section className="border border-kite-border bg-kite-surface p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-xs font-medium uppercase tracking-wide text-kite-muted">
          BB Proximity ({minutesLabel} IST)
        </h2>
        <label
          className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-kite-muted"
          htmlFor="bb-proximity-minutes"
        >
          Candle
          <select
            id="bb-proximity-minutes"
            value={minutes}
            onChange={(event) => onMinutesChange(event.target.value)}
            className="rounded-sm border border-kite-border bg-kite-bg px-1.5 py-1 text-xs normal-case tracking-normal text-kite-text focus:border-kite-orange focus:outline-none"
          >
            {BB_PROXIMITY_MINUTES.map((option) => (
              <option key={option} value={option}>
                {option} min
              </option>
            ))}
          </select>
        </label>
      </div>

      {loadingInterval && !report && (
        <p className="m-0 text-xs text-kite-muted">Loading {minutesLabel} BB proximity…</p>
      )}
      {intervalError && (
        <p className="m-0 text-xs text-kite-red">{intervalError}</p>
      )}

      {!loadingInterval && !intervalError && !report && (
        <p className="m-0 text-xs text-kite-muted">
          {analysisDate
            ? `No usable ${minutesLabel} candles for ${analysisDate} (09:15–15:30 IST).`
            : "BB proximity scan unavailable."}
        </p>
      )}

      {report && (
        <>
          <p className="mb-3 text-[10px] leading-snug text-kite-muted">
            {report.dateKey} · BB(20,2) close (≤ {report.thresholdPct}%) or crossed by
            candle high/low · {crossedTop} upper cross(es), {crossedBottom} lower cross(es)
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <MatchList
              title="BB upper close to or crossed by candle high"
              matches={report.topMatches}
              priceLabel="High"
              minutesLabel={minutesLabel}
            />
            <MatchList
              title="BB lower close to or crossed by candle low"
              matches={report.bottomMatches}
              priceLabel="Low"
              minutesLabel={minutesLabel}
            />
          </div>
        </>
      )}
    </section>
  );
}
