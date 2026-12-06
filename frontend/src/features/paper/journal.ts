/**
 * Trading-journal statistics, computed in the browser from closed trades so the dashboard can
 * filter instantly and group by the user's local day, weekday and hour.
 */
import type { ExitReason, PaperTrade, PositionSide } from './types'

export type Period = '1D' | '7D' | '30D' | '90D' | 'YTD' | 'ALL'
export type SideFilter = 'all' | PositionSide

export interface JournalFilters {
  period: Period
  symbol: string | null
  side: SideFilter
}

export const PERIOD_LABEL: Record<Period, string> = { '1D': 'Today', '7D': '7D', '30D': '30D', '90D': '90D', YTD: 'YTD', ALL: 'All' }

const DAY = 86_400_000

/** Start of the period in epoch ms (local time), or null for all time. */
export function periodStart(period: Period, now = new Date()): number | null {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  switch (period) {
    case '1D':
      return midnight
    case '7D':
      return midnight - 6 * DAY
    case '30D':
      return midnight - 29 * DAY
    case '90D':
      return midnight - 89 * DAY
    case 'YTD':
      return new Date(now.getFullYear(), 0, 1).getTime()
    default:
      return null
  }
}

export const closedMs = (t: PaperTrade) => new Date(t.closedAt).getTime()
export const holdSeconds = (t: PaperTrade) => (closedMs(t) - new Date(t.openedAt).getTime()) / 1000
export const roe = (t: PaperTrade) => (t.margin > 0 ? (t.netPnl / t.margin) * 100 : 0)
export const isWin = (t: PaperTrade) => t.netPnl > 0
export const isLoss = (t: PaperTrade) => t.netPnl < 0

export function filterTrades(trades: PaperTrade[], f: JournalFilters, now = new Date()): PaperTrade[] {
  const start = periodStart(f.period, now)
  return trades.filter(
    (t) => (start === null || closedMs(t) >= start) && (!f.symbol || t.symbol === f.symbol) && (f.side === 'all' || t.side === f.side),
  )
}

export interface Group {
  trades: number
  wins: number
  losses: number
  winRate: number | null
  net: number
  grossProfit: number
  grossLoss: number
  profitFactor: number | null
  avgTrade: number | null
}

export function group(trades: PaperTrade[]): Group {
  let wins = 0
  let losses = 0
  let gp = 0
  let gl = 0
  for (const t of trades) {
    if (t.netPnl > 0) {
      wins++
      gp += t.netPnl
    } else if (t.netPnl < 0) {
      losses++
      gl -= t.netPnl
    }
  }
  const n = trades.length
  return {
    trades: n,
    wins,
    losses,
    winRate: n ? (wins / n) * 100 : null,
    net: gp - gl,
    grossProfit: gp,
    grossLoss: gl,
    profitFactor: gl ? gp / gl : null,
    avgTrade: n ? (gp - gl) / n : null,
  }
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

export interface Bucket extends Group {
  key: string
  label: string
}

export interface JournalStats extends Group {
  breakeven: number
  avgWin: number | null
  avgLoss: number | null
  largestWin: number | null
  largestLoss: number | null
  payoff: number | null
  expectancy: number | null
  fees: number
  avgHoldWin: number | null
  avgHoldLoss: number | null
  avgRoe: number | null
  bestStreak: number
  worstStreak: number
  currentStreak: number
  startEquity: number
  endEquity: number
  returnPct: number | null
  maxDrawdown: number
  maxDrawdownPct: number
  equity: { time: number; equity: number; drawdown: number; buyHold: null }[]
  /** Local calendar day (yyyy-mm-dd) → result. */
  daily: Map<string, { pnl: number; trades: number; wins: number }>
  weekday: Bucket[]
  hour: Bucket[]
  leverage: Bucket[]
  modes: Bucket[]
  reasons: Bucket[]
  symbols: Bucket[]
  distribution: { from: number; to: number; count: number; wins: number }[]
  best: PaperTrade[]
  worst: PaperTrade[]
  /** Trades sorted oldest first. */
  ordered: PaperTrade[]
}

export const dayKey = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const LEVERAGE_BUCKETS: [number, number, string][] = [
  [1, 1, '1×'],
  [2, 5, '2–5×'],
  [6, 10, '6–10×'],
  [11, 25, '11–25×'],
  [26, 50, '26–50×'],
  [51, 100, '51–100×'],
  [101, 200, '101–200×'],
  [201, 500, '201–500×'],
]
const REASON_LABEL: Record<ExitReason, string> = { manual: 'Manual', stop_loss: 'Stop loss', take_profit: 'Take profit', liquidation: 'Liquidated' }

function buckets(trades: PaperTrade[], keys: [string, string][], keyOf: (t: PaperTrade) => string, keepEmpty = true): Bucket[] {
  const by = new Map<string, PaperTrade[]>()
  for (const t of trades) {
    const k = keyOf(t)
    by.set(k, [...(by.get(k) ?? []), t])
  }
  return keys.map(([key, label]) => ({ key, label, ...group(by.get(key) ?? []) })).filter((b) => keepEmpty || b.trades > 0)
}

/** Even-width P&L histogram with zero on a bin edge, so wins and losses never share a bar. */
export function histogram(values: number[], target = 14) {
  if (!values.length) return []
  const lo = Math.min(0, ...values)
  const hi = Math.max(0, ...values)
  const span = hi - lo || Math.abs(hi) || 1
  const raw = span / target
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const start = Math.floor(lo / step) * step
  const n = Math.max(1, Math.ceil((hi - start) / step + 1e-9))
  const bins = Array.from({ length: n }, (_, i) => ({ from: start + i * step, to: start + (i + 1) * step, count: 0, wins: 0 }))
  for (const v of values) {
    // A trade exactly at zero is break-even: put it in the bin just above zero's edge.
    const i = Math.min(n - 1, Math.max(0, Math.floor((v - start) / step)))
    bins[i].count++
    if (v > 0) bins[i].wins++
  }
  return bins
}

/**
 * `trades` are the filtered trades. `before` is the realized P&L of every trade that closed
 * before them, so the equity curve starts at the balance the period actually began with.
 */
export function computeJournal(trades: PaperTrade[], initialBalance: number, before = 0): JournalStats {
  const ordered = [...trades].sort((a, b) => closedMs(a) - closedMs(b) || a.id - b.id)
  const g = group(ordered)
  const wins = ordered.filter(isWin)
  const losses = ordered.filter(isLoss)
  const avgWin = mean(wins.map((t) => t.netPnl))
  const avgLoss = mean(losses.map((t) => t.netPnl))

  let best = 0
  let worst = 0
  let run = 0
  for (const t of ordered) {
    run = t.netPnl > 0 ? (run > 0 ? run + 1 : 1) : t.netPnl < 0 ? (run < 0 ? run - 1 : -1) : 0
    best = Math.max(best, run)
    worst = Math.max(worst, -run)
  }

  const startEquity = initialBalance + before
  let equity = startEquity
  let peak = startEquity
  let maxDd = 0
  let maxDdPct = 0
  const curve: JournalStats['equity'] = []
  if (ordered.length) curve.push({ time: new Date(ordered[0].openedAt).getTime(), equity, drawdown: 0, buyHold: null })
  for (const t of ordered) {
    equity += t.netPnl
    peak = Math.max(peak, equity)
    const dd = peak - equity
    const ddPct = peak > 0 ? (dd / peak) * 100 : 0
    maxDd = Math.max(maxDd, dd)
    maxDdPct = Math.max(maxDdPct, ddPct)
    curve.push({ time: closedMs(t), equity, drawdown: -ddPct, buyHold: null })
  }

  const daily: JournalStats['daily'] = new Map()
  for (const t of ordered) {
    const k = dayKey(closedMs(t))
    const d = daily.get(k) ?? { pnl: 0, trades: 0, wins: 0 }
    d.pnl += t.netPnl
    d.trades++
    if (t.netPnl > 0) d.wins++
    daily.set(k, d)
  }

  const symbols = [...new Set(ordered.map((t) => t.symbol))]
  const byNet = [...ordered].sort((a, b) => b.netPnl - a.netPnl)

  return {
    ...g,
    breakeven: ordered.length - wins.length - losses.length,
    avgWin,
    avgLoss,
    largestWin: wins.length ? Math.max(...wins.map((t) => t.netPnl)) : null,
    largestLoss: losses.length ? Math.min(...losses.map((t) => t.netPnl)) : null,
    payoff: avgWin !== null && avgLoss ? avgWin / -avgLoss : null,
    expectancy: g.avgTrade,
    fees: ordered.reduce((s, t) => s + t.fees, 0),
    avgHoldWin: mean(wins.map(holdSeconds)),
    avgHoldLoss: mean(losses.map(holdSeconds)),
    avgRoe: mean(ordered.map(roe)),
    bestStreak: best,
    worstStreak: worst,
    currentStreak: run,
    startEquity,
    endEquity: equity,
    returnPct: startEquity > 0 ? (equity / startEquity - 1) * 100 : null,
    maxDrawdown: maxDd,
    maxDrawdownPct: maxDdPct,
    equity: curve,
    daily,
    weekday: buckets(
      ordered,
      WEEKDAYS.map((d, i) => [String(i), d]),
      (t) => String((new Date(closedMs(t)).getDay() + 6) % 7),
    ),
    hour: buckets(
      ordered,
      Array.from({ length: 24 }, (_, h) => [String(h), `${String(h).padStart(2, '0')}:00`]),
      (t) => String(new Date(closedMs(t)).getHours()),
    ),
    leverage: buckets(
      ordered,
      LEVERAGE_BUCKETS.map(([, , label]) => [label, label]),
      (t) => LEVERAGE_BUCKETS.find(([lo, hi]) => t.leverage >= lo && t.leverage <= hi)?.[2] ?? '201–500×',
      false,
    ),
    modes: buckets(
      ordered,
      [
        ['isolated', 'Isolated'],
        ['cross', 'Cross'],
      ],
      (t) => t.marginMode ?? 'isolated',
      false,
    ),
    reasons: buckets(ordered, Object.entries(REASON_LABEL) as [string, string][], (t) => t.reason, false),
    symbols: buckets(ordered, symbols.map((s) => [s, s]), (t) => t.symbol).sort((a, b) => b.net - a.net),
    distribution: histogram(ordered.map((t) => t.netPnl)),
    best: byNet.filter(isWin).slice(0, 5),
    worst: byNet.filter(isLoss).reverse().slice(0, 5),
    ordered,
  }
}
