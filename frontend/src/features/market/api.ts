import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { api } from '@/shared/lib/api'
import { realtime } from '@/shared/lib/realtime'
import type { Bar, Quote, SymbolInfo, Timeframe } from '@/shared/lib/types'

export const ALL_TIMEFRAMES: Timeframe[] = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1d', '1w']

export function fetchBars(symbol: string, tf: string, end?: number | null, limit = 500) {
  return api.get<Bar[]>('/market/bars', { symbol, tf, end: end ?? undefined, limit })
}

export function useSymbolSearch(q: string) {
  return useQuery({
    queryKey: ['search', q],
    queryFn: () => api.get<SymbolInfo[]>('/market/search', { q, limit: 40 }),
    enabled: q.trim().length > 0,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  })
}

export function useTimeframes(symbol: string) {
  return useQuery({
    queryKey: ['timeframes', symbol],
    queryFn: () => api.get<Timeframe[]>('/market/timeframes', { symbol }),
    staleTime: Infinity,
  })
}

/** Live quotes for a set of symbols: one REST snapshot, then WebSocket pushes. */
export function useQuotes(symbols: string[]): Record<string, Quote> {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({})
  const key = symbols.join(',')

  const snapshot = useQuery({
    queryKey: ['quotes', key],
    queryFn: () => api.get<Record<string, Quote>>('/market/quotes', { symbols: key }),
    enabled: symbols.length > 0,
    staleTime: 10_000,
  })

  useEffect(() => {
    if (snapshot.data) setQuotes((prev) => ({ ...snapshot.data, ...prev }))
  }, [snapshot.data])

  useEffect(() => {
    if (!key) return
    return realtime.subscribeQuotes(key.split(','), (batch) =>
      setQuotes((prev) => {
        const next = { ...prev }
        for (const q of batch) next[q.symbol] = q
        return next
      }),
    )
  }, [key])

  return quotes
}
