import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { ScriptRunError } from '@/features/scripts/api'
import { api, ApiError } from '@/shared/lib/api'
import type { ScriptError } from '@/shared/lib/types'

import { type BacktestResult, type Overrides, RANGE_DAYS, type RangeKey } from './types'

export interface BacktestParams {
  scriptId: number
  /** Script version; a saved edit re-runs the backtest. */
  version: string
  symbol: string
  timeframe: string
  inputs: Record<string, unknown>
  range: RangeKey
  overrides: Overrides
}

async function runBacktest(p: BacktestParams): Promise<BacktestResult> {
  const days = RANGE_DAYS[p.range]
  // Start at a day boundary so repeated runs hit the same cache key and bars.
  const start = days === null ? null : Math.floor((Date.now() - days * 86_400_000) / 86_400_000) * 86_400_000
  try {
    const res = await api.post<BacktestResult>('/backtest', {
      scriptId: p.scriptId,
      symbol: p.symbol,
      timeframe: p.timeframe,
      inputs: p.inputs,
      start,
      overrides: p.overrides,
    })
    return { ...res, scriptId: p.scriptId }
  } catch (e) {
    if (e instanceof ApiError && e.status === 422 && (e.body as { error?: ScriptError })?.error) {
      throw new ScriptRunError((e.body as { error: ScriptError }).error)
    }
    throw e
  }
}

/** Runs whenever any input changes; the previous result stays on screen while the next one computes. */
export function useBacktest(params: BacktestParams | null) {
  return useQuery({
    queryKey: ['backtest', params],
    queryFn: () => runBacktest(params!),
    enabled: params !== null,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    retry: false,
  })
}
