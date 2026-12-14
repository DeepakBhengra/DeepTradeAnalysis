import { useEffect, useState } from "react";

import { DashboardContent } from "../components/DashboardContent";
import { StockSymbolInput } from "../components/StockSymbolInput";
import { useApplyRefreshTrigger } from "../hooks/useApplyRefreshTrigger";
import { useDashboardData } from "../hooks/useDashboardData";
import { todayIstDateKey } from "../utils/istTime";

const DEFAULT_SYMBOL = "RELIANCE";
const SYMBOL_STORAGE_KEY = "stock-dashboard-symbol";
const DATE_STORAGE_KEY = "stock-dashboard-analysis-date";

function readStoredSymbol(): string {
  const stored = localStorage.getItem(SYMBOL_STORAGE_KEY)?.trim().toUpperCase();
  return stored || DEFAULT_SYMBOL;
}

function readStoredAnalysisDate(): string | null {
  const stored = sessionStorage.getItem(DATE_STORAGE_KEY);
  if (stored === "live") {
    return null;
  }
  if (stored && /^\d{4}-\d{2}-\d{2}$/.test(stored)) {
    return stored;
  }
  return todayIstDateKey();
}

interface StockDashboardWidgetProps {
  isActive: boolean;
  refreshTrigger?: number;
}

export function StockDashboardWidget({
  isActive,
  refreshTrigger = 0,
}: StockDashboardWidgetProps) {
  const [symbolInput, setSymbolInput] = useState(readStoredSymbol);
  const [activeSymbol, setActiveSymbol] = useState(readStoredSymbol);
  const [analysisDate, setAnalysisDate] = useState<string | null>(readStoredAnalysisDate);
  const { data, loading, error, refresh } = useDashboardData(activeSymbol, analysisDate);

  const handleLoad = () => {
    const normalized = symbolInput.trim().toUpperCase();
    if (!normalized) {
      return;
    }
    setActiveSymbol(normalized);
    localStorage.setItem(SYMBOL_STORAGE_KEY, normalized);
  };

  const handleAnalysisDateChange = (next: string | null) => {
    setAnalysisDate(next);
  };

  useEffect(() => {
    sessionStorage.setItem(DATE_STORAGE_KEY, analysisDate ?? "live");
  }, [analysisDate]);

  useApplyRefreshTrigger(refreshTrigger, isActive, () => {
    void refresh();
  });

  return (
    <div hidden={!isActive}>
      <StockSymbolInput
        value={symbolInput}
        onChange={setSymbolInput}
        onLoad={handleLoad}
        loading={loading}
      />
      <DashboardContent
        data={data}
        loading={loading}
        error={error}
        analysisDate={analysisDate}
        onAnalysisDateChange={handleAnalysisDateChange}
        onRefresh={() => void refresh()}
        liveQuoteSymbol={activeSymbol}
        liveQuoteEnabled={isActive}
      />
    </div>
  );
}
