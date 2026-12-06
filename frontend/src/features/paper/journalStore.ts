/** Trading dashboard state: whether it is open, and its filters (kept between visits). */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import type { JournalFilters } from './journal'

export type JournalTab = 'overview' | 'calendar' | 'trades'

interface JournalState extends JournalFilters {
  open: boolean
  tab: JournalTab
  setOpen: (open: boolean, tab?: JournalTab) => void
  setTab: (tab: JournalTab) => void
  setFilters: (patch: Partial<JournalFilters>) => void
}

export const useJournal = create<JournalState>()(
  persist(
    (set) => ({
      open: false,
      tab: 'overview',
      period: 'ALL',
      symbol: null,
      side: 'all',
      setOpen: (open, tab) => set((s) => ({ open, tab: tab ?? s.tab })),
      setTab: (tab) => set({ tab }),
      setFilters: (patch) => set(patch),
    }),
    { name: 'tradescope.journal', partialize: (s) => ({ tab: s.tab, period: s.period, symbol: s.symbol, side: s.side }) },
  ),
)
