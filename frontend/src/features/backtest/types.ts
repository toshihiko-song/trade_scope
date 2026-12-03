import type { ScriptInput, StrategySettings, StrategyTrade } from '@/shared/lib/types'

export interface TradeStats {
  netProfit: number
  netProfitPercent: number
  grossProfit: number
  grossLoss: number
  profitFactor: number | null
  totalTrades: number
  winningTrades: number
  losingTrades: number
  percentProfitable: number | null
  avgTrade: number | null
  avgTradePercent: number | null
  avgWin: number | null
  avgLoss: number | null
  ratioAvgWinLoss: number | null
  largestWin: number | null
  largestLoss: number | null
  largestWinPercent: number | null
  largestLossPercent: number | null
  avgBarsInTrade: number | null
  avgBarsInWinning: number | null
  avgBarsInLosing: number | null
  maxConsecutiveWins: number
  maxConsecutiveLosses: number
  commission: number
}

export interface BacktestSummary {
  all: TradeStats
  long: TradeStats
  short: TradeStats
  openTrades: number
  openPnl: number
  finalEquity: number
  maxDrawdown: number
  maxDrawdownPercent: number
  maxRunup: number
  buyHoldReturn: number | null
  buyHoldReturnPercent: number | null
  sharpe: number | null
  sortino: number | null
  startTime: number | null
  endTime: number | null
  bars: number
}

export interface EquityPoint {
  time: number
  equity: number
  drawdown: number
  buyHold: number | null
}

export interface BacktestResult {
  meta: { title: string; shortTitle: string | null }
  settings: StrategySettings
  /** The script's input declarations, with the values this run used. */
  inputs: ScriptInput[]
  summary: BacktestSummary
  equity: EquityPoint[]
  trades: StrategyTrade[]
  warnings: string[]
  symbol: string
  timeframe: string
  historyStart: number | null
  /** Which script produced this result (set client-side). */
  scriptId?: number
}

export type RangeKey = '1M' | '3M' | '6M' | '1Y' | '2Y' | 'MAX'

export const RANGE_DAYS: Record<RangeKey, number | null> = { '1M': 30, '3M': 91, '6M': 182, '1Y': 365, '2Y': 730, MAX: null }

/** Strategy properties the tester can override; unset fields keep the script's strategy() values. */
export type Overrides = Partial<StrategySettings>
