import { ArrowLeftRight, Bell, BriefcaseBusiness, Code2, FlaskConical, LayoutDashboard, LayoutList, Moon, Search, Settings, Sun, TerminalSquare, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels'

import { AlertEventsLog } from '@/features/alerts/AlertEventsLog'
import { AlertsPanel } from '@/features/alerts/AlertsPanel'
import { CreateAlertDialog } from '@/features/alerts/CreateAlertDialog'
import { useAlerts } from '@/features/alerts/api'
import { useAlertNotifications } from '@/features/alerts/useAlertNotifications'
import { ChartHeader } from '@/features/chart/ChartHeader'
import { ChartView } from '@/features/chart/ChartView'
import { TimeframeQuickSwitch } from '@/features/chart/TimeframeQuickSwitch'
import { useTypeToSearch } from '@/features/chart/useTypeToSearch'
import { IndicatorPicker } from '@/features/indicators/IndicatorPicker'
import { usePaperAccount, usePaperEvents } from '@/features/paper/api'
import { useJournal } from '@/features/paper/journalStore'
import { OrderTicket } from '@/features/paper/OrderTicket'
import { useSystemInfo } from '@/features/settings/api'
import { SettingsDialog } from '@/features/settings/SettingsDialog'
import { SymbolSearch } from '@/features/symbols/SymbolSearch'
import { WatchlistPanel } from '@/features/watchlists/WatchlistPanel'
import { type DockTab, type SidePanel, useWorkspace } from '@/features/workspace/store'
import { realtime, type ConnectionStatus } from '@/shared/lib/realtime'
import { cn } from '@/shared/lib/utils'
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary'
import { Kbd } from '@/shared/ui/input'
import { Tooltip } from '@/shared/ui/overlays'

const ScriptEditor = lazy(() => import('@/features/scripts/ScriptEditor'))
const StrategyTester = lazy(() => import('@/features/backtest/StrategyTester'))
const TradingDock = lazy(() => import('@/features/paper/TradingDock'))
const TradingJournal = lazy(() => import('@/features/paper/TradingJournal'))

const SIDE_LABEL = { watchlist: 'Watchlists', alerts: 'Alerts', trade: 'Trade' } as const
const DOCK_LABEL = { editor: 'Pine editor', tester: 'Strategy tester', events: 'Alert log', trading: 'Paper trading' } as const

export function AppShell() {
  useAlertNotifications()
  usePaperEvents()
  useTypeToSearch()
  const sidePanel = useWorkspace((s) => s.sidePanel)
  const dockOpen = useWorkspace((s) => s.dockOpen)
  const journalOpen = useJournal((s) => s.open)

  const mainLayout = useDefaultLayout({ id: 'ts.main', panelIds: sidePanel ? ['center', 'side'] : ['center'] })
  const centerLayout = useDefaultLayout({ id: 'ts.center', panelIds: dockOpen ? ['chart', 'dock'] : ['chart'] })

  return (
    <div className="ambient flex h-dvh w-full overflow-hidden text-foreground">
      <Rail />
      <div className="flex min-w-0 flex-1 flex-col p-1.5 pl-0">
        <Group
          id="ts.main"
          orientation="horizontal"
          defaultLayout={mainLayout.defaultLayout}
          onLayoutChanged={mainLayout.onLayoutChanged}
          className="min-h-0 flex-1"
        >
          <Panel id="center" minSize={420}>
            <Group
              id="ts.center"
              orientation="vertical"
              defaultLayout={centerLayout.defaultLayout}
              onLayoutChanged={centerLayout.onLayoutChanged}
            >
              <Panel id="chart" minSize={240}>
                <section className="panel flex h-full flex-col overflow-hidden rounded-xl bg-surface">
                  <ChartHeader />
                  <div className="relative min-h-0 flex-1">
                    <ErrorBoundary label="Chart">
                      <ChartView />
                    </ErrorBoundary>
                    <TimeframeQuickSwitch />
                  </div>
                </section>
              </Panel>
              {dockOpen && (
                <>
                  <Separator className="h-1.5" />
                  <Panel id="dock" defaultSize="34%" minSize={160}>
                    <Dock />
                  </Panel>
                </>
              )}
            </Group>
          </Panel>
          {sidePanel && (
            <>
              <Separator className="w-1.5" />
              <Panel id="side" defaultSize={340} minSize={260} maxSize={560}>
                <aside className="panel h-full overflow-hidden rounded-xl bg-surface">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={sidePanel}
                      initial={{ opacity: 0, x: 12 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -12 }}
                      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                      className="h-full"
                    >
                      <ErrorBoundary label={SIDE_LABEL[sidePanel]}>
                        {sidePanel === 'watchlist' ? <WatchlistPanel /> : sidePanel === 'alerts' ? <AlertsPanel /> : <OrderTicket />}
                      </ErrorBoundary>
                    </motion.div>
                  </AnimatePresence>
                </aside>
              </Panel>
            </>
          )}
        </Group>
      </div>

      <SymbolSearch />
      <IndicatorPicker />
      <SettingsDialog />
      <CreateAlertDialog />
      <AnimatePresence>
        {journalOpen && (
          <Suspense key="journal" fallback={null}>
            <ErrorBoundary label="Trading dashboard">
              <TradingJournal />
            </ErrorBoundary>
          </Suspense>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ---- Left icon rail ------------------------------------------------------------------------ */

function Rail() {
  const sidePanel = useWorkspace((s) => s.sidePanel)
  const dockOpen = useWorkspace((s) => s.dockOpen)
  const dockTab = useWorkspace((s) => s.dockTab)
  const theme = useWorkspace((s) => s.theme)
  const { toggleSidePanel, setDock, setSearchOpen, setSettingsOpen, toggleTheme } = useWorkspace.getState()
  const { data: alerts } = useAlerts()
  const activeAlerts = alerts?.filter((a) => a.active).length ?? 0
  const { data: paper } = usePaperAccount()

  const toggleDock = (tab: DockTab) => setDock(!(dockOpen && dockTab === tab), tab)

  return (
    <nav className="flex w-14 shrink-0 flex-col items-center gap-1 py-3">
      <div className="mb-3 flex size-8 items-center justify-center rounded-lg accent-gradient shadow-[0_6px_20px_-6px_var(--accent)]">
        <svg viewBox="0 0 24 24" className="size-4.5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 17l5-6 4 3 6-8 3 3" />
        </svg>
      </div>
      <RailButton label="Search" shortcut="⌘K" onClick={() => setSearchOpen(true)}>
        <Search />
      </RailButton>
      <RailDivider />
      <RailButton label="Watchlists" active={sidePanel === 'watchlist'} onClick={() => toggleSidePanel('watchlist' satisfies SidePanel)} indicator="side">
        <LayoutList />
      </RailButton>
      <RailButton label="Alerts" active={sidePanel === 'alerts'} onClick={() => toggleSidePanel('alerts')} indicator="side" badge={activeAlerts}>
        <Bell />
      </RailButton>
      <RailButton label="Trade (paper)" active={sidePanel === 'trade'} onClick={() => toggleSidePanel('trade')} indicator="side" badge={paper?.openPositions}>
        <ArrowLeftRight />
      </RailButton>
      <RailDivider />
      <RailButton label="Pine editor" active={dockOpen && dockTab === 'editor'} onClick={() => toggleDock('editor')} indicator="dock">
        <Code2 />
      </RailButton>
      <RailButton label="Strategy tester" active={dockOpen && dockTab === 'tester'} onClick={() => toggleDock('tester')} indicator="dock">
        <FlaskConical />
      </RailButton>
      <RailButton label="Alert log" active={dockOpen && dockTab === 'events'} onClick={() => toggleDock('events')} indicator="dock">
        <TerminalSquare />
      </RailButton>
      <RailButton label="Positions & stats" active={dockOpen && dockTab === 'trading'} onClick={() => toggleDock('trading')} indicator="dock">
        <BriefcaseBusiness />
      </RailButton>
      <RailButton label="Trading dashboard" onClick={() => useJournal.getState().setOpen(true)}>
        <LayoutDashboard />
      </RailButton>
      <div className="flex-1" />
      <ModeChip />
      <RailButton label={theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={toggleTheme}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={theme} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }} transition={{ duration: 0.2 }}>
            {theme === 'dark' ? <Sun /> : <Moon />}
          </motion.span>
        </AnimatePresence>
      </RailButton>
      <RailButton label="Settings" onClick={() => setSettingsOpen(true)}>
        <Settings />
      </RailButton>
      <ConnectionDot />
    </nav>
  )
}

function RailButton({
  label,
  shortcut,
  active,
  onClick,
  children,
  indicator,
  badge,
}: {
  label: string
  shortcut?: string
  active?: boolean
  onClick: () => void
  children: ReactNode
  indicator?: 'side' | 'dock'
  badge?: number
}) {
  return (
    <Tooltip content={label} side="right" shortcut={shortcut}>
      <button
        onClick={onClick}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          'relative flex size-10 items-center justify-center rounded-xl text-muted transition-colors duration-200 hover:text-foreground [&_svg]:size-[18px]',
          active && 'text-foreground',
        )}
      >
        {active && (
          <motion.span
            layoutId={`rail-${indicator}`}
            className="absolute inset-0 rounded-xl bg-surface-2 ring-1 ring-border-strong"
            transition={{ type: 'spring', stiffness: 500, damping: 38 }}
          />
        )}
        <span className="relative">{children}</span>
        {badge ? (
          <span className="absolute top-1 right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-semibold text-accent-foreground">
            {badge}
          </span>
        ) : null}
      </button>
    </Tooltip>
  )
}

function RailDivider() {
  return <div className="my-1.5 h-px w-6 bg-border" />
}

function ModeChip() {
  const { data } = useSystemInfo()
  const live = data?.tradingMode === 'live'
  return (
    <Tooltip content={live ? 'Live trading mode' : 'Paper trading — no real orders'} side="right">
      <span
        className={cn(
          'mb-1 rounded-md px-1.5 py-0.5 text-[9px] font-bold tracking-widest uppercase',
          live ? 'bg-down/15 text-down' : 'bg-up/12 text-up',
        )}
      >
        {live ? 'Live' : 'Paper'}
      </span>
    </Tooltip>
  )
}

function ConnectionDot() {
  const [status, setStatus] = useState<ConnectionStatus>(realtime.getStatus())
  useEffect(() => realtime.onStatus(setStatus), [])
  const label = status === 'open' ? 'Live data connected' : status === 'connecting' ? 'Connecting…' : 'Disconnected — retrying'
  return (
    <Tooltip content={label} side="right">
      <span className="mt-2 flex size-6 items-center justify-center">
        <span
          className={cn(
            'size-2 rounded-full transition-colors',
            status === 'open' ? 'bg-up shadow-[0_0_8px_var(--up)]' : status === 'connecting' ? 'animate-pulse bg-warn' : 'bg-down',
          )}
        />
      </span>
    </Tooltip>
  )
}

/* ---- Bottom dock ---------------------------------------------------------------------------- */

function Dock() {
  const dockTab = useWorkspace((s) => s.dockTab)
  const setDock = useWorkspace((s) => s.setDock)
  return (
    <section className="panel flex h-full flex-col overflow-hidden rounded-xl bg-surface">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
        {(
          [
            ['editor', 'Pine editor', Code2],
            ['tester', 'Strategy tester', FlaskConical],
            ['events', 'Alert log', TerminalSquare],
            ['trading', 'Paper trading', BriefcaseBusiness],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setDock(true, id)}
            className={cn(
              'relative flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors',
              dockTab === id ? 'text-foreground' : 'text-muted hover:text-foreground',
            )}
          >
            {dockTab === id && <motion.span layoutId="dock-tab" className="absolute inset-0 rounded-md bg-surface-2" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
            <Icon className="relative size-3.5" />
            <span className="relative">{label}</span>
          </button>
        ))}
        <div className="flex-1" />
        <span className="mr-2 hidden items-center gap-1 text-[10px] text-subtle md:flex">
          <Kbd>⌘K</Kbd> search
        </span>
        <button onClick={() => setDock(false)} className="rounded-md p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-foreground" aria-label="Close dock">
          <X className="size-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <ErrorBoundary key={dockTab} label={DOCK_LABEL[dockTab]}>
        {dockTab === 'editor' ? (
          <Suspense fallback={<div className="skeleton m-4 h-[calc(100%-2rem)] rounded-lg" />}>
            <ScriptEditor />
          </Suspense>
        ) : dockTab === 'tester' ? (
          <Suspense fallback={<div className="skeleton m-4 h-[calc(100%-2rem)] rounded-lg" />}>
            <StrategyTester />
          </Suspense>
        ) : dockTab === 'trading' ? (
          <Suspense fallback={<div className="skeleton m-4 h-[calc(100%-2rem)] rounded-lg" />}>
            <TradingDock />
          </Suspense>
        ) : (
          <AlertEventsLog />
        )}
        </ErrorBoundary>
      </div>
    </section>
  )
}
