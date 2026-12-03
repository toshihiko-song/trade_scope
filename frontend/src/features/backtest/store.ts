/** Strategy tester choices, persisted so the tester reopens as it was left. */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import type { Overrides, RangeKey } from './types'

interface TesterState {
  scriptId: number | null
  range: RangeKey
  /** Per-script property overrides, keyed by script id. */
  overrides: Record<number, Overrides>
  /** Per-script input values set in the tester, keyed by script id. */
  inputs: Record<number, Record<string, unknown>>
  setScript: (id: number | null) => void
  setRange: (range: RangeKey) => void
  setOverrides: (id: number, overrides: Overrides) => void
  setInputs: (id: number, inputs: Record<string, unknown> | null) => void
}

export const useTester = create<TesterState>()(
  persist(
    (set) => ({
      scriptId: null,
      range: '6M',
      overrides: {},
      inputs: {},
      setScript: (scriptId) => set({ scriptId }),
      setRange: (range) => set({ range }),
      setOverrides: (id, o) => set((s) => ({ overrides: { ...s.overrides, [id]: o } })),
      setInputs: (id, values) =>
        set((s) => {
          const next = { ...s.inputs }
          if (values) next[id] = values
          else delete next[id]
          return { inputs: next }
        }),
    }),
    { name: 'tradescope.tester', version: 1 },
  ),
)

/** True for scripts declared with strategy() (the ones the tester can run). */
export function isStrategySource(source: string): boolean {
  return /^\s*strategy\s*\(/m.test(source)
}
