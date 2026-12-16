export interface Candle {
  timestamp: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface BollingerBands {
  upper: number;
  middle: number;
  lower: number;
}

export interface MacdValues {
  macdLine: number;
  signalLine: number;
  histogram: number;
}

export interface IndicatorSnapshot {
  timestamp: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  bollinger: BollingerBands;
  rsi: number;
  macd: MacdValues;
}

export type Decision = "BUY" | "SELL" | "HOLD";

export type VolumeDirection = "bullish" | "bearish" | "neutral";

export interface VolumeSnapshot {
  rvol: number;
  volumeSma: number;
  direction: VolumeDirection;
}

export interface VolumeFlags {
  highRvol: boolean;
  lowRvol: boolean;
  volumeConfirmsBuy: boolean;
  volumeConfirmsSell: boolean;
  volumeDryUp: boolean;
}

export interface DepthLevel {
  price: number;
  orders: number;
  quantity: number;
}

export interface DepthWall {
  price: number;
  quantity: number;
}

export interface DepthSnapshot {
  lastPrice: number;
  buyQuantity: number;
  sellQuantity: number;
  imbalanceRatio: number;
  nearBidQty: number;
  nearAskQty: number;
  spread: number;
  bids: DepthLevel[];
  asks: DepthLevel[];
  strongestBidWall: DepthWall | null;
  strongestAskWall: DepthWall | null;
}

export interface DepthFlags {
  bidDominant: boolean;
  askDominant: boolean;
  tightSpread: boolean;
  bidWallNearPrice: boolean;
  askWallNearPrice: boolean;
}

export type ConfidenceBand = "strong" | "moderate" | "weak" | "avoid";

export interface ConfidenceResult {
  score: number;
  band: ConfidenceBand;
  technicalScore: number;
  volumeScore: number;
  depthScore: number;
  reasons: string[];
}

export interface RuleFlags {
  isTopClose: boolean;
  isBottomClose: boolean;
  isParallel: boolean;
  nearOverbought: boolean;
  nearOversold: boolean;
  bullCross: boolean;
  bearCross: boolean;
  histIncreasing: boolean;
  histDecreasing: boolean;
}

export interface DecisionResult {
  decision: Decision;
  reasons: string[];
  snapshot: IndicatorSnapshot;
  deepak?: DeepakDecisionResult | null;
  deepak2?: DeepakDecisionResult | null;
}

export type DeepakBbMatchType = "crossed" | "close";

export interface DeepakScenarioEvent {
  scenarioKey: string;
  timeIst: string;
  bbMatchType?: DeepakBbMatchType;
}

export type DeepakExitReason =
  | "target"
  | "deepak2_stop"
  | "breakeven"
  | "flip"
  | "eod"
  | "stop_loss";

export interface DeepakExitSignal {
  timeIst: string;
  price: number;
  targetHit: boolean;
  profit: number | null;
  profitTarget: number;
  exitReason?: DeepakExitReason;
  stopLossHit?: boolean;
  deepak2StopScenarioKey?: string;
}

export interface DeepakTradeSignal {
  side: "BUY" | "SELL";
  scenarioKey: string;
  scenarioNumber: number;
  timeIst: string;
  price: number;
  bbMatchType: DeepakBbMatchType;
  profitTarget: number;
  exit: DeepakExitSignal | null;
}

export interface DeepakDecisionResult {
  dateKey: string;
  decision: Decision;
  activeScenario: string | null;
  scenarioTrail: DeepakScenarioEvent[];
  signals: DeepakTradeSignal[];
  reasons: string[];
  snapshot: IndicatorSnapshot;
}

export interface DeepakDecisionScan {
  dateKey: string;
  sessionStart: string;
  sessionEnd: string;
  results: DeepakDecisionResult[];
}

export interface Deepak3TradeSignal extends DeepakTradeSignal {
  confidenceFactors: string[];
}

export interface Deepak3DecisionResult extends Omit<DeepakDecisionResult, "signals"> {
  signals: Deepak3TradeSignal[];
  confidenceFactors: string[];
}

export interface Deepak3DecisionScan {
  dateKey: string;
  sessionStart: string;
  sessionEnd: string;
  results: Deepak3DecisionResult[];
  tradingSymbols: string[];
  sectors: string[];
}

export interface Deepak3DayScanEntry {
  tradingSymbol: string;
  sector: string;
  snapshots: IndicatorSnapshot[];
}

export type DeepproEventKind =
  | "smi_cross"
  | "stall_at_highs"
  | "stall_at_lows"
  | "smi_exit_overbought"
  | "smi_exit_oversold"
  | "macd_bear_cross"
  | "macd_bull_cross";

export interface DeepproBbProximity {
  /** Absolute gap % between price extreme and band (of close) */
  gapPct: number;
  /** Signed gap %: positive = outside/beyond band, negative = inside */
  signedGapPct: number;
  matchType: "crossed" | "close" | null;
  price: number;
  bbLevel: number;
}

export interface DeepproSignal {
  side: "BUY" | "SELL";
  rule: "deeppro";
  dateKey: string;
  /** SMI cross candle time (IST) */
  timeIst: string;
  /** Nearby chart-event time (stall / OB-OS exit / MACD cross) */
  eventTimeIst: string;
  eventKind: DeepproEventKind;
  price: number;
  smi: number;
  smiSignal: number;
  /** Peak SMI (SELL) or trough SMI (BUY, most negative) in lookback */
  peakSmi: number;
  /** RSI at SMI cross candle */
  rsi: number;
  /** RSI at event candle */
  eventRsi: number;
  /** BB upper proximity at event candle (high vs upper) */
  bbUpperProximity: DeepproBbProximity;
  /** BB lower proximity at event candle (low vs lower) */
  bbLowerProximity: DeepproBbProximity;
  macdHistogram: number;
  reasons: string[];
}

export interface DeepproScanResult {
  dateKey: string;
  rule: "deeppro";
  sessionStart: string;
  sessionEnd: string;
  signals: DeepproSignal[];
}

/** RulePNB scenario keys from PNB favourable profit-range study. */
export type RulePnbScenarioKey =
  | "buy_quality"
  | "sell_quality"
  | "buy_extended"
  | "sell_cascade"
  | "buy_cascade";

export interface RulePnbSignal {
  side: "BUY" | "SELL";
  rule: "rulePnb";
  dateKey: string;
  timeIst: string;
  scenarioKey: RulePnbScenarioKey;
  /** Candle mid (high+low)/2 */
  price: number;
  smi: number;
  rsi: number;
  bbUpperProximity: DeepproBbProximity;
  bbLowerProximity: DeepproBbProximity;
  reasons: string[];
}

export interface RulePnbScanResult {
  dateKey: string;
  rule: "rulePnb";
  sessionStart: string;
  sessionEnd: string;
  signals: RulePnbSignal[];
}

/** RuleSUNPHARMA scenario keys from SUNPHARMA favourable profit-range study. */
export type RuleSunpharmaScenarioKey =
  | "buy_quality"
  | "sell_quality"
  | "buy_extended"
  | "sell_cascade"
  | "buy_cascade";

export interface RuleSunpharmaSignal {
  side: "BUY" | "SELL";
  rule: "ruleSunpharma";
  dateKey: string;
  timeIst: string;
  scenarioKey: RuleSunpharmaScenarioKey;
  /** Candle mid (high+low)/2 */
  price: number;
  smi: number;
  rsi: number;
  bbUpperProximity: DeepproBbProximity;
  bbLowerProximity: DeepproBbProximity;
  reasons: string[];
}

export interface RuleSunpharmaScanResult {
  dateKey: string;
  rule: "ruleSunpharma";
  sessionStart: string;
  sessionEnd: string;
  signals: RuleSunpharmaSignal[];
}

/**
 * RuleSUNPHARMA1 — SMI black↔red cross entries with fixed % square-off.
 * Separate from RuleSUNPHARMA; not mixed into other rule engines.
 */
export type RuleSunpharma1ScenarioKey = "sell_smi_down_cross" | "buy_smi_up_cross";

export interface RuleSunpharma1Exit {
  timeIst: string;
  price: number;
  /** True when favourable mid move reached squareOffPct. */
  targetHit: boolean;
  /** Realized favourable move % from entry mid (positive when in profit direction). */
  profitPct: number;
  squareOffPct: number;
}

export interface RuleSunpharma1Signal {
  side: "BUY" | "SELL";
  rule: "ruleSunpharma1";
  dateKey: string;
  timeIst: string;
  scenarioKey: RuleSunpharma1ScenarioKey;
  /** Entry candle mid (high+low)/2 */
  price: number;
  smi: number;
  signal: number;
  prevSmi: number;
  prevSignal: number;
  rsi: number;
  squareOffPct: number;
  exit: RuleSunpharma1Exit | null;
  reasons: string[];
}

export interface RuleSunpharma1ScanResult {
  dateKey: string;
  rule: "ruleSunpharma1";
  sessionStart: string;
  sessionEnd: string;
  signals: RuleSunpharma1Signal[];
}

/**
 * Deeppro1 — generic (all-stock) SMI black↔red cross entries with fixed % square-off.
 * Same cross + 0.45% SQ logic as RuleSUNPHARMA1 / RulePNB1, without a symbol lock.
 * Separate from Deeppro (exhaustion) and from per-symbol favourable rules.
 */
export type Deeppro1ScenarioKey = "sell_smi_down_cross" | "buy_smi_up_cross";

export type Deeppro1ExitReason = "target" | "breakeven" | "flip" | "eod";

export interface Deeppro1Exit {
  timeIst: string;
  price: number;
  /** True when favourable mid move reached squareOffPct. */
  targetHit: boolean;
  /** Realized favourable move % from entry mid (positive when in profit direction). */
  profitPct: number;
  squareOffPct: number;
  exitReason: Deeppro1ExitReason;
  /** Arm threshold used for breakeven exits (absent on pure target exits). */
  breakevenArmPct?: number;
}

export interface Deeppro1Signal {
  side: "BUY" | "SELL";
  rule: "deeppro1" | "deeppro2";
  dateKey: string;
  timeIst: string;
  scenarioKey: Deeppro1ScenarioKey;
  /** Entry candle mid (high+low)/2 */
  price: number;
  smi: number;
  signal: number;
  prevSmi: number;
  prevSignal: number;
  rsi: number;
  squareOffPct: number;
  exit: Deeppro1Exit | null;
  reasons: string[];
}

export interface Deeppro1ScanResult {
  dateKey: string;
  rule: "deeppro1" | "deeppro2";
  sessionStart: string;
  sessionEnd: string;
  signals: Deeppro1Signal[];
}

/** Per-symbol favourable profit-range rules (LTM / ICICIGI / TECHM / TVSMOTOR / POLICYBZR). */
export type FavourableSymbolRuleId =
  | "ruleLtm"
  | "ruleIcicigi"
  | "ruleTechm"
  | "ruleTvsmotor"
  | "rulePolicybzr";

export type FavourableSymbolScenarioKey =
  | "buy_quality"
  | "sell_quality"
  | "buy_extended"
  | "sell_cascade"
  | "buy_cascade";

export interface FavourableSymbolSignal {
  side: "BUY" | "SELL";
  rule: FavourableSymbolRuleId;
  dateKey: string;
  timeIst: string;
  scenarioKey: FavourableSymbolScenarioKey;
  /** Candle mid (high+low)/2 */
  price: number;
  smi: number;
  rsi: number;
  bbUpperProximity: DeepproBbProximity;
  bbLowerProximity: DeepproBbProximity;
  reasons: string[];
}

export interface FavourableSymbolScanResult {
  dateKey: string;
  rule: FavourableSymbolRuleId;
  sessionStart: string;
  sessionEnd: string;
  signals: FavourableSymbolSignal[];
}

export interface ParameterCheckCandleRef {
  timeIst: string;
  intervalLabel: string;
  high: number;
  low: number;
  close: number;
  candleColor: "green" | "red";
}

export interface SidewaysParameterCheck {
  id: string;
  label: string;
  passed: boolean;
  value: string;
  threshold: string;
  candleRef?: ParameterCheckCandleRef;
  matchType?: "close" | "crossed";
  gapPct?: number;
}

export interface SidewaysTrendParameters {
  bollinger: {
    length: number;
    stdDev: number;
    maType: "SMA";
    field: "close";
  };
  rsi: { period: number };
  macd: { fastPeriod: number; slowPeriod: number; signalPeriod: number };
  sessionWindow: {
    start: string;
    end: string;
    timezone: string;
  };
  candleCountInWindow: number;
  avgRsi: number | null;
  avgMacdHistogram: number | null;
  avgBandWidthPct: number | null;
  checks: SidewaysParameterCheck[];
}

export interface SidewaysTrendState {
  isSidewaysTrend: boolean;
  bbTopRange: number | null;
  bbBottomRange: number | null;
  nearBbTopRange: boolean;
  nearBbBottomRange: boolean;
  sessionDate: string | null;
  parameters: SidewaysTrendParameters | null;
}

export interface SidewaysDebug {
  targetDateKey: string | null;
  rawSessionCount: number;
  usableSessionCount: number;
}

export interface BbProximityMatch {
  timeIst: string;
  intervalLabel: string;
  price: number;
  bbLevel: number;
  gapPct: number;
  matchType: "close" | "crossed";
  isSessionExtreme: boolean;
  candleColor: "green" | "red";
  high: number;
  low: number;
  bbUpper: number;
  bbLower: number;
}

export interface BbProximityReport {
  dateKey: string;
  /** Candle size used for this scan. */
  intervalMinutes: 5 | 10 | 15;
  thresholdPct: number;
  topMatches: BbProximityMatch[];
  bottomMatches: BbProximityMatch[];
}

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
  bbMatchType: DeepakBbMatchType;
  exitReason?: DeepakExitReason | null;
}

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

export interface DeepakBacktestResult {
  trades: DeepakBacktestTrade[];
  summary: DeepakBacktestSummary;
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

export interface DeepakWatchPartyBacktestTrade extends DeepakBacktestTrade {
  exitReason: DeepakExitReason | null;
  stopLossHit: boolean;
  deepak2StopScenarioKey: string | null;
  deepak2StopTimeIst: string | null;
}

export interface DeepakWatchPartyBacktestSummary extends DeepakBacktestSummary {
  stopsHit: number;
}

export interface DeepakWatchPartyBacktestResult {
  trades: DeepakWatchPartyBacktestTrade[];
  summary: DeepakWatchPartyBacktestSummary;
}

export interface DeepakWatchPartyBacktestPayload {
  symbol: string;
  tradingSymbol: string;
  fromDate: string;
  toDate: string;
  trades: DeepakWatchPartyBacktestTrade[];
  summary: DeepakWatchPartyBacktestSummary;
  runAt: string;
}

export interface DeepakWatchPartyDayScanTrade extends DeepakWatchPartyBacktestTrade {
  symbol: string;
  tradingSymbol: string;
  sector: string;
  strategy: "deepak-watch-party";
}

export interface DeepakWatchPartyDayScanSummary extends DeepakDayScanSummary {
  stopsHit: number;
}

export interface DeepakWatchPartyDayScanPayload {
  date: string;
  trades: DeepakWatchPartyDayScanTrade[];
  errors: DeepakDayScanError[];
  summary: DeepakWatchPartyDayScanSummary;
  runAt: string;
}

export interface DeepakDayScanTrade extends DeepakBacktestTrade {
  symbol: string;
  tradingSymbol: string;
  sector: string;
  confidenceFactors?: string[];
  /**
   * Last same-day session mid while the trade is still open (exitTimeIst null).
   * Used for unrealized P&L in Day Order / Samco.
   */
  markPrice?: number | null;
  /** Set when Samco % stop-loss closes the trade during day-scan post-processing. */
  stopLossHit?: boolean;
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
    /** Full watchlist order, so the page can mark which names are still waiting. */
    symbols: string[];
    /** Symbols that already have a live quote in this watch. */
    sampledNames: string[];
    /** Symbols in the quote or candle batch being read right now. */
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
  bbMatchType: DeepakBbMatchType;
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
  /** Mid (high+low)/2 at simulatedTimeIst. */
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
  /** Per-symbol mark at the current simulated candle (for open unrealized P&L). */
  marks: DayScanSimulationMark[];
  errors: DeepakDayScanError[];
  summary: DayScanSimulationSummary;
  /** Present when the simulator is running the live Deeppro4 order-book watch. */
  deeppro4?: {
    phase: "idle" | "collecting" | "signaled" | "historical";
    elapsedMs: number;
    windowMs: number;
    symbolCount: number;
    sampledSymbols: number;
    note: string;
  };
  /** Present when the simulator is running the live Deeppro5 order-book watch. */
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
  /** Present when the simulator is running the live Deeppro6 candle watch. */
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
