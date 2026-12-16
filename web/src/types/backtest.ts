export interface DeepakBacktestTrade {
  date: string;
  side: "BUY" | "SELL";
  scenarioNumber: number;
  scenarioKey: string;
  entryTimeIst: string;
  entryPrice: number;
  exitTimeIst: string | null;
  exitPrice: number | null;
  targetHit: boolean;
  profit: number | null;
  profitTarget: number;
  bbMatchType: "crossed" | "close";
  exitReason?: DeepakExitReason | null;
  stopLossHit?: boolean;
  deepak2StopScenarioKey?: string | null;
  deepak2StopTimeIst?: string | null;
}

export type DeepakExitReason =
  | "target"
  | "deepak2_stop"
  | "breakeven"
  | "flip"
  | "eod"
  | "stop_loss";

export interface DeepakBacktestSummary {
  tradingDaysScanned: number;
  dateRange: { from: string | null; to: string | null };
  totalSignals: number;
  buyCount: number;
  sellCount: number;
  targetsHit: number;
  targetsMissed: number;
  avgProfit: number | null;
}

export interface DeepakBacktestPayload {
  symbol: string;
  tradingSymbol: string;
  fromDate: string;
  toDate: string;
  trades: DeepakBacktestTrade[];
  summary: DeepakBacktestSummary;
  runAt: string;
}

export interface DeepakDayScanTrade extends DeepakBacktestTrade {
  symbol: string;
  tradingSymbol: string;
  sector: string;
  confidenceFactors?: string[];
  /** Last session mid while still open — for unrealized P&L. */
  markPrice?: number | null;
}

export interface DeepakDayScanError {
  tradingSymbol: string;
  sector: string;
  error: string;
}

export interface DeepakDayScanSummary {
  stocksScanned: number;
  stocksWithSignals: number;
  totalSignals: number;
  buyCount: number;
  sellCount: number;
  targetsHit: number;
  targetsMissed: number;
  avgProfit: number | null;
  errorCount: number;
  stopsHit?: number;
}

export interface DeepakDayScanPayload {
  date: string;
  trades: DeepakDayScanTrade[];
  errors: DeepakDayScanError[];
  summary: DeepakDayScanSummary;
  runAt: string;
  /** Present for Deeppro5 so the page can show a live watch instead of an empty result. */
  deeppro5?: {
    phase: "idle" | "collecting" | "signaled" | "historical";
    elapsedMs: number;
    windowMs: number;
    minutes: 5 | 10 | 15;
    symbolCount: number;
    sampledSymbols: number;
    symbols: string[];
    sampledNames: string[];
    readingSymbols: string[];
    activity: "quotes" | "candles" | "watching";
    note: string;
  };
  /** Present for Deeppro6 so the page can show the same live candle watch. */
  deeppro6?: {
    phase: "idle" | "collecting" | "signaled" | "historical";
    elapsedMs: number;
    windowMs: number;
    minutes: 5 | 10 | 15;
    symbolCount: number;
    sampledSymbols: number;
    symbols: string[];
    sampledNames: string[];
    readingSymbols: string[];
    activity: "quotes" | "candles" | "watching";
    note: string;
  };
}

export interface DeepakWatchPartyDayScanTrade extends DeepakDayScanTrade {
  strategy: "deepak-watch-party";
}

export interface DeepakWatchPartyDayScanPayload {
  date: string;
  trades: DeepakWatchPartyDayScanTrade[];
  errors: DeepakDayScanError[];
  summary: DeepakDayScanSummary & { stopsHit: number };
  runAt: string;
}

export type DayScanStrategy =
  | "deepak"
  | "deepak-2"
  | "deepak-3"
  | "deepak-watch-party"
  | "deeppro"
  | "deeppro1"
  | "deeppro2"
  | "deeppro3"
  | "deeppro4"
  | "deeppro5"
  | "deeppro6"
  | "rulePnb"
  | "ruleSunpharma"
  | "ruleLtm"
  | "ruleIcicigi"
  | "ruleTechm"
  | "ruleTvsmotor"
  | "rulePolicybzr";

export interface DayScanSimulationSignal extends DeepakDayScanTrade {
  strategy: DayScanStrategy;
  exitReason?: DeepakExitReason | null;
  stopLossHit?: boolean;
}

export interface DayScanSimulationExit {
  date: string;
  strategy: DayScanStrategy;
  side: "BUY" | "SELL";
  scenarioNumber: number;
  scenarioKey: string;
  tradingSymbol: string;
  symbol: string;
  sector: string;
  entryTimeIst: string;
  entryPrice: number;
  exitTimeIst: string;
  exitPrice: number;
  targetHit: boolean;
  profit: number | null;
  profitTarget: number;
  bbMatchType: "crossed" | "close";
  exitReason: DeepakExitReason | null;
  stopLossHit: boolean;
}

export interface DayScanSimulationSummary {
  stocksScanned: number;
  stocksWithSignals: number;
  entryCount: number;
  exitCount: number;
  openPositions: number;
  buyCount: number;
  sellCount: number;
  targetsHit: number;
  stopsHit: number;
  avgProfit: number | null;
  errorCount: number;
}

export interface DayScanSimulationMark {
  tradingSymbol: string;
  price: number;
  timeIst: string;
}

export interface DayScanSimulationPayload {
  date: string;
  simulation: {
    sessionIndex: number;
    sessionCandleCount: number;
    simulatedTimeIst: string;
  };
  entries: DayScanSimulationSignal[];
  exits: DayScanSimulationExit[];
  marks?: DayScanSimulationMark[];
  errors: DeepakDayScanError[];
  summary: DayScanSimulationSummary;
  deeppro4?: {
    phase: "idle" | "collecting" | "signaled" | "historical";
    elapsedMs: number;
    windowMs: number;
    symbolCount: number;
    sampledSymbols: number;
    note: string;
  };
  deeppro5?: {
    phase: "idle" | "collecting" | "signaled" | "historical";
    elapsedMs: number;
    windowMs: number;
    minutes: 5 | 10 | 15;
    symbolCount: number;
    sampledSymbols: number;
    symbols: string[];
    sampledNames: string[];
    readingSymbols: string[];
    activity: "quotes" | "candles" | "watching";
    note: string;
  };
  deeppro6?: {
    phase: "idle" | "collecting" | "signaled" | "historical";
    elapsedMs: number;
    windowMs: number;
    minutes: 5 | 10 | 15;
    symbolCount: number;
    sampledSymbols: number;
    symbols: string[];
    sampledNames: string[];
    readingSymbols: string[];
    activity: "quotes" | "candles" | "watching";
    note: string;
  };
}
