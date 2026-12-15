import { useEffect, useState } from "react";

import { KiteConnectButton } from "./components/KiteConnectButton";
import { ThemeToggle } from "./components/ThemeToggle";
import { WidgetTabs, type AppWidget } from "./components/WidgetTabs";
import { DayScanSimulationProvider } from "./context/DayScanSimulationContext";
import { DeepakBacktestWidget } from "./widgets/DeepakBacktestWidget";
import { DeepakDayScanWidget } from "./widgets/DeepakDayScanWidget";
import { DayOrderSimulatorWidget } from "./widgets/DayOrderSimulatorWidget";
import { DayScanSimulatorWidget } from "./widgets/DayScanSimulatorWidget";
import { DayScanPostMortemWidget } from "./widgets/DayScanPostMortemWidget";
import { DeepakPostMortemWidget } from "./widgets/DeepakPostMortemWidget";
import { SamcoTradingWidget } from "./widgets/SamcoTradingWidget";
import { StockDashboardWidget } from "./widgets/StockDashboardWidget";
import { readLocalStorage, writeLocalStorage } from "./utils/safeStorage";

const TAB_STORAGE_KEY = "trading-active-widget";
const LEGACY_TAB_STORAGE_KEY = "pnb-active-widget";

const subtitles: Record<AppWidget, string> = {
  stockDashboard: "15m signals and charts for any NSE equity.",
  deepakBacktest: "Backtest Deepak BUY/SELL scenarios over a date range for any NSE equity.",
  deepakDayScan:
    "Run Deepak / Deepak-2 / Deepak-3 / Watch Party / Deeppro / Deeppro1 rules on sector large-caps for a single session date.",
  deepakPostMortem:
    "Grade Deepak / Deepak-2 / Deeppro / Deeppro1 signals vs the session path for any NSE symbol and date.",
  dayScanPostMortem:
    "Day-scan a session date with any rule variant, then grade signal stocks vs the session path.",
  dayScanSimulator:
    "Replay any Day Scan rule variant candle-by-candle. Date, rule, entry range, profit %, stop-loss, and quantity are shared with Day Order Simulator and Samco Trading.",
  dayOrderSimulator:
    "Paper-trades the Day Scan Simulator entry and exit signals with ₹1,00,00,000 capital. Settings match Day Scan Simulator and Samco Trading.",
  samcoTrading:
    "Samco MIS execution of the Day Scan Simulator entry and exit signals. Settings match Day Scan Simulator and Day Order Simulator.",
};

function readStoredTab(): AppWidget {
  const stored =
    readLocalStorage(TAB_STORAGE_KEY) ?? readLocalStorage(LEGACY_TAB_STORAGE_KEY);

  if (stored === "stockDashboard") {
    return "stockDashboard";
  }
  if (stored === "bbTrendBacktest" || stored === "deepakBacktest") {
    return "deepakBacktest";
  }
  if (stored === "deepakDayScan") {
    return "deepakDayScan";
  }
  // Removed dedicated tabs — Deepak-2/3/Watch Party day scans live under Deepak Day Scan
  // rule variant; Deepak-2 Backtest maps to Deepak Backtest.
  if (
    stored === "deepak2Backtest" ||
    stored === "deepak2DayScan" ||
    stored === "deepak3DayScan" ||
    stored === "deepakWatchPartyDayScan"
  ) {
    return stored === "deepak2Backtest" ? "deepakBacktest" : "deepakDayScan";
  }
  if (stored === "deepakPostMortem") {
    return "deepakPostMortem";
  }
  if (stored === "dayScanPostMortem") {
    return "dayScanPostMortem";
  }
  if (stored === "dayScanSimulator") {
    return "dayScanSimulator";
  }
  if (stored === "dayOrderSimulator") {
    return "dayOrderSimulator";
  }
  if (stored === "samcoTrading") {
    return "samcoTrading";
  }
  return "stockDashboard";
}

export function App() {
  const [activeWidget, setActiveWidget] = useState<AppWidget>(readStoredTab);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  useEffect(() => {
    writeLocalStorage(TAB_STORAGE_KEY, activeWidget);
  }, [activeWidget]);

  const handleKiteConnected = () => {
    setRefreshTrigger((value) => value + 1);
  };

  return (
    <div className="min-h-screen bg-kite-bg text-kite-text">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-kite-orange px-3 py-2">
        <div>
          <h1 className="m-0 text-base font-semibold text-kite-text">
            Trading Tools
          </h1>
          <p className="mt-1 text-xs text-kite-muted">{subtitles[activeWidget]}</p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <ThemeToggle />
          <KiteConnectButton onConnected={handleKiteConnected} />
        </div>
      </header>

      <WidgetTabs active={activeWidget} onChange={setActiveWidget} />

      <DayScanSimulationProvider>
        <StockDashboardWidget
          isActive={activeWidget === "stockDashboard"}
          refreshTrigger={refreshTrigger}
        />
        <DeepakBacktestWidget
          isActive={activeWidget === "deepakBacktest"}
          refreshTrigger={refreshTrigger}
        />
        <DeepakDayScanWidget
          isActive={activeWidget === "deepakDayScan"}
          refreshTrigger={refreshTrigger}
        />
        <DeepakPostMortemWidget
          isActive={activeWidget === "deepakPostMortem"}
          refreshTrigger={refreshTrigger}
        />
        <DayScanPostMortemWidget
          isActive={activeWidget === "dayScanPostMortem"}
          refreshTrigger={refreshTrigger}
        />
        <DayScanSimulatorWidget isActive={activeWidget === "dayScanSimulator"} />
        <DayOrderSimulatorWidget isActive={activeWidget === "dayOrderSimulator"} />
        <SamcoTradingWidget isActive={activeWidget === "samcoTrading"} />
      </DayScanSimulationProvider>
    </div>
  );
}
