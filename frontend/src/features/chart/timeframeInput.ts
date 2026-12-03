/** Parsing for the type-on-chart timeframe box: "15" → 15m, "4h" / "240" → 4h, "1d" → 1d. */
import type { Timeframe } from '@/shared/lib/types'

const MINUTES: Record<Timeframe, number> = {
  '1m': 1,
  '3m': 3,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '2h': 120,
  '4h': 240,
  '1d': 1440,
  '1w': 10080,
}
const ORDER = Object.keys(MINUTES) as Timeframe[]
const UNIT: Record<string, number> = { '': 1, m: 1, h: 60, d: 1440, w: 10080 }

/** The supported timeframe the input names exactly, or null. A bare number means minutes. */
export function parseTimeframe(input: string): Timeframe | null {
  const m = /^(\d+)\s*([mhdw]?)$/i.exec(input.trim())
  if (!m) return null
  const minutes = Number(m[1]) * UNIT[m[2].toLowerCase()]
  return ORDER.find((tf) => MINUTES[tf] === minutes) ?? null
}

/** Timeframes to offer while typing: the exact match first, then those whose number starts with the input. */
export function suggestTimeframes(input: string): Timeframe[] {
  const text = input.trim().toLowerCase()
  const exact = parseTimeframe(text)
  const m = /^(\d+)\s*([mhdw]?)$/.exec(text)
  const prefix = m && !m[2] ? m[1] : null
  const rest = prefix
    ? ORDER.filter((tf) => tf !== exact && (tf.startsWith(prefix) || String(MINUTES[tf]).startsWith(prefix)))
    : []
  return exact ? [exact, ...rest] : rest
}
