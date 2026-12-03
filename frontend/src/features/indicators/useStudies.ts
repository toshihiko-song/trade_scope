import { type QueryKey, useQueries } from '@tanstack/react-query'
import type { Chart } from 'klinecharts'
import { useEffect, useMemo } from 'react'

import { applyStudy, PINE, removeStudy } from '@/features/indicators/pineIndicator'
import { runScript, ScriptRunError, useScripts } from '@/features/scripts/api'
import { type Study, useWorkspace } from '@/features/workspace/store'
import type { ScriptResult, Timeframe } from '@/shared/lib/types'

const REFRESH: Partial<Record<Timeframe, number>> = { '1m': 10_000, '3m': 15_000, '5m': 20_000, '15m': 30_000 }

export interface StudyState {
  study: Study
  result?: ScriptResult
  loading: boolean
  error?: string
}

/** How far back the chart has loaded, tagged with the symbol/timeframe it belongs to. */
export interface LoadedRange {
  key: string
  oldest: number
}

export function useStudies(chart: Chart | null, symbol: string, timeframe: Timeframe, loaded: LoadedRange | null): StudyState[] {
  // Ignore a range left over from the previous symbol/timeframe until the new data arrives.
  const oldest = loaded?.key === `${symbol}|${timeframe}` ? loaded.oldest : null
  const studies = useWorkspace((s) => s.studies)
  const scripts = useScripts().data

  const queries = useQueries({
    queries: studies.map((st) => {
      const script = scripts?.find((s) => s.id === st.scriptId)
      return {
        queryKey: ['study', st.scriptId, script?.updatedAt, symbol, timeframe, st.inputs, oldest],
        queryFn: () => runScript({ scriptId: st.scriptId, symbol, timeframe, inputs: st.inputs, limit: 1500, start: oldest }),
        enabled: Boolean(script) && oldest !== null,
        // Scrolling back re-runs over more history; keep showing the current result meanwhile
        // (only for the same symbol/timeframe, never another market's values).
        placeholderData: (prev: ScriptResult | undefined, prevQuery?: { queryKey: QueryKey }) =>
          prevQuery?.queryKey[1] === st.scriptId && prevQuery.queryKey[4] === symbol && prevQuery.queryKey[5] === timeframe
            ? prev
            : undefined,
        refetchInterval: REFRESH[timeframe] ?? 60_000,
        retry: (count: number, err: Error) => !(err instanceof ScriptRunError) && count < 2,
        staleTime: 5_000,
      }
    }),
  })

  const stamp = queries.map((q) => q.dataUpdatedAt).join(',')

  useEffect(() => {
    if (!chart) return
    studies.forEach((st, i) => {
      const data = queries[i]?.data
      if (data) applyStudy(chart, st.uid, data, st.visible)
    })
    const live = new Set(studies.map((s) => s.uid))
    for (const ind of chart.getIndicators({ name: PINE })) {
      if (!live.has(ind.id)) removeStudy(chart, ind.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, studies, stamp])

  // When the script itself is gone (deleted), drop the study from the chart.
  useEffect(() => {
    if (!chart || !scripts) return
    for (const st of studies) {
      if (!scripts.some((s) => s.id === st.scriptId)) useWorkspace.getState().removeStudy(st.uid)
    }
  }, [chart, scripts, studies])

  return useMemo(
    () =>
      studies.map((study, i) => {
        const q = queries[i]
        return {
          study,
          result: q?.data,
          loading: Boolean(q?.isFetching && (!q?.data || q?.isPlaceholderData)),
          error: q?.error ? (q.error instanceof ScriptRunError ? `Line ${q.error.error.line}: ${q.error.message}` : q.error.message) : undefined,
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [studies, stamp, queries.map((q) => q.status + String(q.isFetching)).join()],
  )
}
