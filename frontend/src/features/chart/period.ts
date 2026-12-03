import type { KLineData, Period } from 'klinecharts'

import type { Bar, Timeframe } from '@/shared/lib/types'

const MAP: Record<Timeframe, Period> = {
  '1m': { type: 'minute', span: 1 },
  '3m': { type: 'minute', span: 3 },
  '5m': { type: 'minute', span: 5 },
  '15m': { type: 'minute', span: 15 },
  '30m': { type: 'minute', span: 30 },
  '1h': { type: 'hour', span: 1 },
  '2h': { type: 'hour', span: 2 },
  '4h': { type: 'hour', span: 4 },
  '1d': { type: 'day', span: 1 },
  '1w': { type: 'week', span: 1 },
}

export function toPeriod(tf: Timeframe): Period {
  return MAP[tf]
}

export function toTimeframe(p: Period): Timeframe {
  const hit = (Object.entries(MAP) as [Timeframe, Period][]).find(([, v]) => v.type === p.type && v.span === p.span)
  return hit ? hit[0] : '1h'
}

export function toKLine(b: Bar): KLineData {
  return { timestamp: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }
}

export const TF_LABEL: Record<Timeframe, string> = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1H',
  '2h': '2H',
  '4h': '4H',
  '1d': '1D',
  '1w': '1W',
}
