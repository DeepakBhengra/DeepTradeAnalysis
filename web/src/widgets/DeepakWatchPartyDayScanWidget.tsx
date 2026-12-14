import { useRef, useState } from "react";

import { useApplyRefreshTrigger } from "../hooks/useApplyRefreshTrigger";
import { DayScanProgressBanner } from "../components/DayScanProgressBanner";
import { DayScanRunControls } from "../components/DayScanRunControls";
import { DeepakRulesPanel } from "../components/DeepakRulesPanel";
import { SectorBacktestResultsTable } from "../components/SectorBacktestResultsTable";
import { SectorWatchlistPreview } from "../components/SectorWatchlistPreview";
import { SECTOR_WATCHLIST_SIZE } from "../data/sectorWatchlist";
import { useDeepakWatchPartyDayScan } from "../hooks/useDeepakWatchPartyDayScan";
import { todayIstDateKey } from "../utils/istTime";

interface DeepakWatchPartyDayScanWidgetProps {
  isActive: boolean;
  refreshTrigger?: number;
}

export function DeepakWatchPartyDayScanWidget({
  isActive,
  refreshTrigger = 0,
}: DeepakWatchPartyDayScanWidgetProps) {
  const [date, setDate] = useState(todayIstDateKey);
  const [watchlistExpanded, setWatchlistExpanded] = useState(false);
  const { data, loading, loadingElapsedSec, error, info, run, stop } = useDeepakWatchPartyDayScan();
  const hasRunRef = useRef(false);

  const handleRun = () => {
    hasRunRef.current = true;
    void run(date);
  };

  useApplyRefreshTrigger(refreshTrigger, isActive, () => {
    if (hasRunRef.current) {
      void run(date);
    }
  });

  return (
    <div hidden={!isActive}>
      <main className="mx-auto flex max-w-6xl flex-col gap-3 p-3">
        <DayScanRunControls
          date={date}
          onDateChange={setDate}
          loading={loading}
          onRun={handleRun}
          onStop={stop}
          description={
            <>
              Scans {SECTOR_WATCHLIST_SIZE} large-cap stocks for Deepak entries at 10:15 IST with
              Deepak-2 watch-party stop-loss exits. May take 2–15 minutes depending on Kite response
              time.
            </>
          }
        />

        <SectorWatchlistPreview
          expanded={watchlistExpanded}
          onToggle={() => setWatchlistExpanded((value) => !value)}
        />
        <DeepakRulesPanel variant="deepak" />

        {loading && <DayScanProgressBanner date={date} elapsedSeconds={loadingElapsedSec} />}

        {info && (
          <section className="border border-kite-border bg-kite-surface p-3 text-xs text-kite-muted">
            {info}
          </section>
        )}

        {error && (
          <section className="border border-kite-red/30 bg-kite-surface p-3 text-xs text-kite-red">
            {error}
          </section>
        )}

        {!data && !loading && !error && !info && (
          <section className="border border-kite-border bg-kite-surface p-3 text-xs text-kite-muted">
            Pick a date and click Run Scan to evaluate Watch Party entries (Deepak @ 10:15 with
            Deepak-2 stop-loss) across the sector watchlist.
          </section>
        )}

        {data && <SectorBacktestResultsTable payload={data} showStopSummary />}
      </main>
    </div>
  );
}
