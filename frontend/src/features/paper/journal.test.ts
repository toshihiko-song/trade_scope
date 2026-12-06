import { describe, expect, it } from 'vitest'

import { computeJournal, filterTrades, histogram, periodStart } from './journal'
import type { PaperTrade } from './types'

let id = 0
function trade(netPnl: number, closedAt: string, extra: Partial<PaperTrade> = {}): PaperTrade {
  id++
  return {
    id,
    positionId: id,
    symbol: 'MEXC:BTC/USDT',
    side: 'long',
    quantity: 1,
    entryPrice: 100,
    exitPrice: 100,
    leverage: 10,
    marginMode: 'isolated',
    margin: 100,
    grossPnl: netPnl,
    fees: 1,
    netPnl,
    reason: 'manual',
    note: '',
    openedAt: new Date(new Date(closedAt).getTime() - 3_600_000).toISOString(),
    closedAt,
    ...extra,
  }
}

describe('trading journal', () => {
  const trades = [
    trade(50, '2026-01-05T10:00:00'),
    trade(-20, '2026-01-05T15:00:00', { side: 'short', leverage: 50, reason: 'stop_loss' }),
    trade(30, '2026-01-06T10:00:00'),
    trade(-40, '2026-01-07T10:00:00', { symbol: 'US:AAPL', marginMode: 'cross', leverage: 300 }),
    trade(-10, '2026-01-08T10:00:00'),
  ]

  it('summarises wins and losses', () => {
    const j = computeJournal(trades, 1000)
    expect(j.trades).toBe(5)
    expect(j.wins).toBe(2)
    expect(j.losses).toBe(3)
    expect(j.winRate).toBeCloseTo(40)
    expect(j.net).toBeCloseTo(10)
    expect(j.profitFactor).toBeCloseTo(80 / 70)
    expect(j.avgWin).toBeCloseTo(40)
    expect(j.avgLoss).toBeCloseTo(-70 / 3)
    expect(j.largestWin).toBe(50)
    expect(j.largestLoss).toBe(-40)
    expect(j.bestStreak).toBe(1)
    expect(j.worstStreak).toBe(2)
    expect(j.currentStreak).toBe(-2)
    expect(j.endEquity).toBeCloseTo(1010)
    expect(j.maxDrawdown).toBeCloseTo(50) // peak 1060 → 1010
    expect(j.best.map((t) => t.netPnl)).toEqual([50, 30])
    expect(j.worst.map((t) => t.netPnl)).toEqual([-40, -20, -10])
  })

  it('groups by day, symbol, leverage and exit', () => {
    const j = computeJournal(trades, 1000)
    expect(j.daily.get('2026-01-05')).toEqual({ pnl: 30, trades: 2, wins: 1 })
    expect(j.symbols[0].key).toBe('MEXC:BTC/USDT')
    expect(j.leverage.map((b) => b.label)).toEqual(['6–10×', '26–50×', '201–500×'])
    expect(j.modes.map((b) => [b.key, b.trades])).toEqual([
      ['isolated', 4],
      ['cross', 1],
    ])
    expect(j.reasons.find((r) => r.key === 'stop_loss')?.trades).toBe(1)
    expect(j.weekday.reduce((s, b) => s + b.trades, 0)).toBe(5)
    expect(j.hour.find((h) => h.key === '10')?.trades).toBe(4)
  })

  it('filters by period, symbol and side', () => {
    const now = new Date('2026-01-08T12:00:00')
    expect(filterTrades(trades, { period: '1D', symbol: null, side: 'all' }, now)).toHaveLength(1)
    expect(filterTrades(trades, { period: '7D', symbol: null, side: 'short' }, now)).toHaveLength(1)
    expect(filterTrades(trades, { period: 'ALL', symbol: 'US:AAPL', side: 'all' }, now)).toHaveLength(1)
    expect(periodStart('ALL')).toBeNull()
  })

  it('keeps zero on a histogram edge', () => {
    const bins = histogram([-35, -5, 3, 12, 48])
    expect(bins.some((b) => b.from === 0)).toBe(true)
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(5)
    expect(bins.every((b) => b.wins === 0 || b.from >= 0)).toBe(true)
  })
})
