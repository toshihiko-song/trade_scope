/** Workspace UI state, persisted to localStorage. Server data lives in TanStack Query. */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import type { Timeframe } from '@/shared/lib/types'
import { uid } from '@/shared/lib/utils'

export type ChartType = 'candle_solid' | 'candle_stroke' | 'ohlc' | 'area'
export type SidePanel = 'watchlist' | 'alerts' | 'trade'
export type DockTab = 'editor' | 'events' | 'tester' | 'trading'
export type Theme = 'dark' | 'light'

export type LineDash = 'solid' | 'dashed' | 'dotted'

/** Look of a drawing. New drawings use the last style picked; null means the theme's accent. */
export interface DrawingStyle {
  color: string | null
  width: number
  dash: LineDash
}

export const DEFAULT_DRAWING_STYLE: DrawingStyle = { color: null, width: 1.5, dash: 'solid' }

export interface Study {
  uid: string
  scriptId: number
  name: string
  inputs: Record<string, unknown>
  visible: boolean
}

interface WorkspaceState {
  symbol: string
  timeframe: Timeframe
  chartType: ChartType
  theme: Theme
  sidePanel: SidePanel | null
  dockOpen: boolean
  dockTab: DockTab
  activeWatchlistId: number | null
  studies: Study[]
  drawingTool: string | null
  magnet: boolean
  drawingStyle: DrawingStyle
  drawingsLocked: boolean
  drawingsHidden: boolean
  editorScriptId: number | null
  searchOpen: boolean
  /** Text typed on the chart that opened the search; consumed when the search opens. */
  searchSeed: string
  /** Contents of the type-on-chart timeframe box, or null when it is closed. */
  quickTf: string | null
  /** A time the chart should scroll to (e.g. a trade clicked in the strategy tester). */
  chartFocus: { time: number; nonce: number } | null
  settingsOpen: boolean
  indicatorsOpen: boolean

  setSymbol: (symbol: string) => void
  setTimeframe: (tf: Timeframe) => void
  setChartType: (t: ChartType) => void
  toggleTheme: () => void
  toggleSidePanel: (panel: SidePanel) => void
  openSidePanel: (panel: SidePanel) => void
  setSidePanel: (panel: SidePanel | null) => void
  setDock: (open: boolean, tab?: DockTab) => void
  setActiveWatchlist: (id: number | null) => void
  addStudy: (scriptId: number, name: string) => void
  updateStudy: (uid: string, patch: Partial<Study>) => void
  removeStudy: (uid: string) => void
  setDrawingTool: (tool: string | null) => void
  toggleMagnet: () => void
  setDrawingStyle: (style: DrawingStyle) => void
  toggleDrawingsLocked: () => void
  toggleDrawingsHidden: () => void
  openEditor: (scriptId: number | null) => void
  setSearchOpen: (open: boolean) => void
  openSearch: (seed: string) => void
  setQuickTf: (text: string | null) => void
  focusChart: (time: number) => void
  setSettingsOpen: (open: boolean) => void
  setIndicatorsOpen: (open: boolean) => void
}

export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set) => ({
      symbol: 'MEXC:BTC/USDT',
      timeframe: '1h',
      chartType: 'candle_solid',
      theme: 'dark',
      sidePanel: 'watchlist',
      dockOpen: false,
      dockTab: 'editor',
      activeWatchlistId: null,
      studies: [],
      drawingTool: null,
      magnet: false,
      drawingStyle: DEFAULT_DRAWING_STYLE,
      drawingsLocked: false,
      drawingsHidden: false,
      editorScriptId: null,
      searchOpen: false,
      searchSeed: '',
      quickTf: null,
      chartFocus: null,
      settingsOpen: false,
      indicatorsOpen: false,

      // PSE only has daily/weekly data: snap before anything fetches an unsupported timeframe.
      setSymbol: (symbol) =>
        set((s) => ({ symbol, timeframe: symbol.startsWith('PSE:') && !['1d', '1w'].includes(s.timeframe) ? '1d' : s.timeframe })),
      setTimeframe: (timeframe) => set({ timeframe }),
      setChartType: (chartType) => set({ chartType }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
      toggleSidePanel: (panel) => set((s) => ({ sidePanel: s.sidePanel === panel ? null : panel })),
      openSidePanel: (sidePanel) => set({ sidePanel }),
      setSidePanel: (sidePanel) => set({ sidePanel }),
      setDock: (dockOpen, tab) => set((s) => ({ dockOpen, dockTab: tab ?? s.dockTab })),
      setActiveWatchlist: (activeWatchlistId) => set({ activeWatchlistId }),
      addStudy: (scriptId, name) =>
        set((s) => ({ studies: [...s.studies, { uid: uid('st_'), scriptId, name, inputs: {}, visible: true }] })),
      updateStudy: (id, patch) => set((s) => ({ studies: s.studies.map((st) => (st.uid === id ? { ...st, ...patch } : st)) })),
      removeStudy: (id) => set((s) => ({ studies: s.studies.filter((st) => st.uid !== id) })),
      setDrawingTool: (drawingTool) => set({ drawingTool }),
      toggleMagnet: () => set((s) => ({ magnet: !s.magnet })),
      setDrawingStyle: (drawingStyle) => set({ drawingStyle }),
      toggleDrawingsLocked: () => set((s) => ({ drawingsLocked: !s.drawingsLocked })),
      toggleDrawingsHidden: () => set((s) => ({ drawingsHidden: !s.drawingsHidden })),
      openEditor: (editorScriptId) => set({ editorScriptId, dockOpen: true, dockTab: 'editor' }),
      setSearchOpen: (searchOpen) => set({ searchOpen, searchSeed: '' }),
      openSearch: (searchSeed) => set({ searchOpen: true, searchSeed }),
      setQuickTf: (quickTf) => set({ quickTf }),
      focusChart: (time) => set((s) => ({ chartFocus: { time, nonce: (s.chartFocus?.nonce ?? 0) + 1 } })),
      setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
      setIndicatorsOpen: (indicatorsOpen) => set({ indicatorsOpen }),
    }),
    {
      name: 'tradescope.workspace',
      version: 1,
      partialize: (s) => ({
        symbol: s.symbol,
        timeframe: s.timeframe,
        chartType: s.chartType,
        theme: s.theme,
        sidePanel: s.sidePanel,
        dockOpen: s.dockOpen,
        dockTab: s.dockTab,
        activeWatchlistId: s.activeWatchlistId,
        studies: s.studies,
        magnet: s.magnet,
        drawingStyle: s.drawingStyle,
        editorScriptId: s.editorScriptId,
      }),
    },
  ),
)
