import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, ApiError } from '@/shared/lib/api'
import type { Script, ScriptError, ScriptResult } from '@/shared/lib/types'

const KEY = ['scripts']

export function useScripts() {
  return useQuery({ queryKey: KEY, queryFn: () => api.get<Script[]>('/scripts'), staleTime: 30_000 })
}

export function useSaveScript() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (s: { id?: number | null; name: string; source: string }) =>
      s.id ? api.patch<Script>(`/scripts/${s.id}`, { name: s.name, source: s.source }) : api.post<Script>('/scripts', s),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useDeleteScript() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.delete(`/scripts/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export class ScriptRunError extends Error {
  readonly error: ScriptError
  constructor(error: ScriptError) {
    super(error.message)
    this.error = error
  }
}

export async function runScript(params: {
  scriptId?: number
  source?: string
  symbol: string
  timeframe: string
  inputs?: Record<string, unknown>
  limit?: number
  /** Oldest bar time loaded on the chart; the run covers everything from there to now. */
  start?: number | null
}): Promise<ScriptResult> {
  const body = {
    source: params.source,
    symbol: params.symbol,
    timeframe: params.timeframe,
    inputs: params.inputs ?? {},
    limit: params.limit ?? 1000,
    start: params.start ?? null,
  }
  try {
    return params.scriptId
      ? await api.post<ScriptResult>(`/scripts/${params.scriptId}/run`, body)
      : await api.post<ScriptResult>('/scripts/run', body)
  } catch (e) {
    if (e instanceof ApiError && e.status === 422 && (e.body as { error?: ScriptError })?.error) {
      throw new ScriptRunError((e.body as { error: ScriptError }).error)
    }
    throw e
  }
}
