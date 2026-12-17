import type { SimulationStatus } from "../hooks/useDayScanSimulation";

interface SimulationControlsProps {
  status: SimulationStatus;
  sessionIndex: number;
  sessionCandleCount: number;
  simulatedTimeIst: string | null;
  loading: boolean;
  /** Today's session opens on the latest candle before now. */
  startAtLatest?: boolean;
  /** Replaces the idle candle hint. */
  idleHint?: string;
  /** Replaces the running candle progress line. */
  progressLabel?: string;
  onStart: () => void;
  onPause: () => void;
  onStop: () => void;
  onRefresh?: () => void;
}

export function SimulationControls({
  status,
  sessionIndex,
  sessionCandleCount,
  simulatedTimeIst,
  loading,
  startAtLatest = false,
  idleHint,
  progressLabel,
  onStart,
  onPause,
  onStop,
  onRefresh,
}: SimulationControlsProps) {
  const isPlaying = status === "playing";
  const isWaiting = status === "waiting";
  const isIdle = status === "idle";
  const isComplete = status === "complete";
  const canPause = isPlaying || isWaiting;
  const canStop = !isIdle;
  const canStart = !isPlaying && !isWaiting && !loading;

  const progressPct =
    sessionCandleCount > 0
      ? Math.round(((sessionIndex + 1) / sessionCandleCount) * 100)
      : 0;

  const progressText =
    progressLabel ??
    (simulatedTimeIst && sessionCandleCount > 0
      ? `Simulation · ${simulatedTimeIst} IST · Candle ${sessionIndex + 1} / ${sessionCandleCount}`
      : idleHint ??
        (startAtLatest
          ? "Simulation · press Start to open the latest candle before now"
          : "Simulation · press Start to begin at 09:15 IST"));

  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="cursor-pointer rounded-sm border border-kite-orange bg-kite-orange px-2.5 py-1 text-xs font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        onClick={onStart}
        disabled={!canStart}
      >
        {status === "paused" ? "Resume" : "Start"}
      </button>
      <button
        type="button"
        className="cursor-pointer rounded-sm border border-kite-border bg-kite-surface px-2.5 py-1 text-xs text-kite-text hover:bg-kite-surface disabled:cursor-not-allowed disabled:opacity-50"
        onClick={onPause}
        disabled={!canPause}
      >
        Pause
      </button>
      <button
        type="button"
        className="cursor-pointer rounded-sm border border-kite-border bg-kite-surface px-2.5 py-1 text-xs text-kite-text hover:bg-kite-surface disabled:cursor-not-allowed disabled:opacity-50"
        onClick={onStop}
        disabled={!canStop}
      >
        Stop
      </button>
      {onRefresh && (
        <button
          type="button"
          className="cursor-pointer rounded-sm border border-kite-border bg-kite-surface px-2.5 py-1 text-xs text-kite-text hover:bg-kite-surface disabled:cursor-not-allowed disabled:opacity-50"
          onClick={onRefresh}
          disabled={loading}
          title="Reload this page and the current session"
        >
          Refresh
        </button>
      )}
      <span className="text-xs text-kite-muted">{progressText}</span>
      {sessionCandleCount > 0 && (
        <div className="h-1.5 w-32 overflow-hidden rounded-full bg-kite-surface">
          <div
            className="h-full bg-kite-orange transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}
      {isWaiting && (
        <span className="text-xs text-kite-orange">Waiting for next candle…</span>
      )}
      {isComplete && (
        <span className="text-xs text-kite-green">Session complete</span>
      )}
      {loading && (isPlaying || isWaiting) && (
        <span className="text-xs text-kite-muted">Updating…</span>
      )}
    </div>
  );
}
