/** API types (mirrors backend schemas; JSON is camelCase). */

export type Timeframe = '1m' | '3m' | '5m' | '15m' | '30m' | '1h' | '2h' | '4h' | '1d' | '1w'

export interface Bar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface SymbolInfo {
  symbol: string
  name: string
  market: 'crypto' | 'stock'
  kind: 'spot' | 'perp' | 'equity' | 'etf' | 'index'
  exchange: string
  currency: string | null
}

export interface Quote {
  symbol: string
  last: number
  change: number | null
  changePct: number | null
  volume: number | null
  time: number | null
}

export interface WatchlistItem {
  id: number
  symbol: string
  position: number
}

export interface Watchlist {
  id: number
  name: string
  position: number
  items: WatchlistItem[]
}

export interface DrawingPoint {
  timestamp?: number
  value?: number
  dataIndex?: number
}

export interface Drawing {
  id: string
  symbol: string
  kind: string
  points: DrawingPoint[]
  styles?: Record<string, unknown> | null
  extendData?: unknown
  locked: boolean
  visible: boolean
}

export interface Script {
  id: number
  name: string
  source: string
  preset: boolean
  updatedAt: string
}

export interface ScriptInput {
  id: string
  type: 'int' | 'float' | 'bool' | 'string' | 'color' | 'source' | 'timeframe'
  title: string
  defval: unknown
  value: unknown
  minval?: number
  maxval?: number
  step?: number
  options?: unknown[]
  group?: string
  tooltip?: string
}

export interface ScriptPlot {
  id: string
  title: string
  style: 'line' | 'stepline' | 'histogram' | 'columns' | 'circles' | 'cross' | 'area'
  linewidth: number
  offset: number
  histbase: number
  display: string
  values: (number | null)[]
  color: string | null
  colors?: (string | null)[]
}

export interface ScriptShapePoint {
  index: number
  time: number
  shape: string
  location: string
  value: number | null
  color: string | null
  text: string
  textColor: string | null
  size: string
  char: string | null
}

export interface StrategySettings {
  initialCapital: number
  qtyType: 'fixed' | 'cash' | 'percent_of_equity'
  qtyValue: number
  pyramiding: number
  commissionType: 'percent' | 'cash_per_contract' | 'cash_per_order'
  commissionValue: number
  slippage: number
  processOrdersOnClose: boolean
}

export interface StrategyTrade {
  number: number
  direction: 'long' | 'short'
  qty: number
  entryId: string
  entryPrice: number
  entryTime: number
  entryBar: number
  entryComment: string | null
  exitId: string | null
  exitPrice: number | null
  exitTime: number | null
  exitBar: number | null
  exitComment: string | null
  commission: number
  pnl: number
  pnlPercent: number
  runup: number
  drawdown: number
  open: boolean
}

export interface StrategyReport {
  settings: StrategySettings
  trades: StrategyTrade[]
  commissionPaid: number
  mintick: number
  activeFrom: number | null
}

export interface ScriptResult {
  meta: { title: string; shortTitle: string | null; overlay: boolean; precision: number | null; kind: string }
  inputs: ScriptInput[]
  plots: ScriptPlot[]
  hlines: { id: string; title: string; price: number; color: string | null; linestyle: string; linewidth: number }[]
  fills: { id: string; a: string; b: string; color: string | null; colors?: (string | null)[]; title: string }[]
  shapes: { id: string; title: string; points: ScriptShapePoint[] }[]
  bgcolors: { id: string; title: string; colors: (string | null)[] }[]
  barcolors: (string | null)[] | null
  alertconditions: { id: string; title: string; message: string; values: boolean[] }[]
  alerts: { index: number; time: number; message: string }[]
  lines?: { id: number; t1: number; y1: number; t2: number; y2: number; extend: 'none' | 'left' | 'right' | 'both'; color: string | null; style: string; width: number }[]
  boxes?: ScriptBox[]
  labels?: ScriptLabel[]
  warnings: string[]
  times: number[]
  /** Present for strategy() scripts: the trades to mark on the chart. */
  strategy?: StrategyReport | null
}

export interface ScriptError {
  message: string
  line: number
  col: number
}

export type AlertKind = 'price' | 'drawing' | 'change' | 'script'
export type AlertOperator =
  | 'crossing'
  | 'crossing_up'
  | 'crossing_down'
  | 'greater_than'
  | 'less_than'
  | 'up'
  | 'down'
  | 'either'
export type AlertFrequency = 'once' | 'once_per_bar' | 'once_per_bar_close' | 'every_time'
export type Channel = 'inapp' | 'telegram' | 'discord' | 'desktop' | 'email'

export interface AlertInput {
  name: string
  symbol: string
  timeframe: string
  kind: AlertKind
  operator: AlertOperator
  value?: number | null
  bars?: number | null
  drawingId?: string | null
  scriptId?: number | null
  scriptInputs?: Record<string, unknown> | null
  conditionId?: string | null
  frequency: AlertFrequency
  cooldownSeconds?: number
  channels: Channel[]
  message?: string
  expiresAt?: string | null
}

export interface Alert extends AlertInput {
  id: number
  active: boolean
  status: 'active' | 'triggered' | 'expired' | 'paused' | 'error'
  lastError: string | null
  triggerCount: number
  lastTriggeredAt: string | null
  createdAt: string
}

export interface AlertEvent {
  id: number
  alertId: number | null
  alertName: string
  symbol: string
  price: number | null
  message: string
  deliveries: Record<string, string>
  createdAt: string
}

export interface Preferences {
  cryptoExchanges: string[]
  defaultSymbol: string
  defaultTimeframe: Timeframe
  telegramEnabled: boolean
  telegramBotToken: string
  telegramChatId: string
  discordEnabled: boolean
  discordWebhookUrl: string
  desktopEnabled: boolean
  emailEnabled: boolean
  smtpHost: string
  smtpPort: number
  smtpUsername: string
  smtpPassword: string
  emailFrom: string
  emailTo: string
}

export interface SystemInfo {
  tradingMode: 'paper' | 'live'
  liveTradingEnabled: boolean
  supportedExchanges: string[]
}

/** box.new() output, placed by bar time. */
export interface ScriptBox {
  id: number
  t1: number
  t2: number
  top: number
  bottom: number
  borderColor: string | null
  borderWidth: number
  borderStyle: string
  bgcolor: string | null
  extend: 'none' | 'left' | 'right' | 'both'
  text: string
  textColor: string | null
  textSize: string
  textHalign: string
  textValign: string
}

/** label.new() output; `y` already resolves yloc.abovebar/belowbar. */
export interface ScriptLabel {
  id: number
  t: number
  y: number
  text: string
  color: string | null
  style: string
  textColor: string | null
  size: string
  textAlign: string
  yloc: string
  tooltip: string | null
}
