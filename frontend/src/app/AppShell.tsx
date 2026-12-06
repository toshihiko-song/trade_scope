import {
  ArrowLeftRight,
  Bell,
  BriefcaseBusiness,
  CandlestickChart,
  Code2,
  FlaskConical,
  LayoutDashboard,
  LayoutList,
  MoreHorizontal,
  Moon,
  Search,
  Settings,
  Sun,
  TerminalSquare,
  X,
} from 'lucide-react'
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
import { useIsPhone } from '@/shared/lib/useMediaQuery'
import { cn } from '@/shared/lib/utils'
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary'
import { Kbd } from '@/shared/ui/input'
import { Dialog, DialogContent, Tooltip } from '@/shared/ui/overlays'

const ScriptEditor = lazy(() => import('@/features/scripts/ScriptEditor'))
const StrategyTester = lazy(() => import('@/features/backtest/StrategyTester'))
const TradingDock = lazy(() => import('@/features/paper/TradingDock'))
const TradingJournal = lazy(() => import('@/features/paper/TradingJournal'))

const SIDE_LABEL = { watchlist: 'Watchlists', alerts: 'Alerts', trade: 'Trade' } as const
const DOCK_LABEL = { editor: 'Pine editor', tester: 'Strategy tester', events: 'Alert log', trading: 'Paper trading' } as const

const DOCK_TABS: [DockTab, string, typeof Code2][] = [
  ['editor', 'Pine editor', Code2],
  ['tester', 'Strategy tester', FlaskConical],
  ['events', 'Alert log', TerminalSquare],
  ['trading', 'Paper trading', BriefcaseBusiness],
]

export function AppShell() {
  useAlertNotifications()
  usePaperEvents()
  useTypeToSearch()
  const phone = useIsPhone()
  const journalOpen = useJournal((s) => s.open)

  return (
    <div className="ambient flex h-dvh w-full overflow-hidden text-foreground">
      {phone ? <PhoneWorkspace /> : <DesktopWorkspace />}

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

/* ---- Desktop: rail, chart, resizable dock and side panel ----------------------------------- */

function DesktopWorkspace() {
  const sidePanel = useWorkspace((s) => s.sidePanel)
  const dockOpen = useWorkspace((s) => s.dockOpen)

  const mainLayout = useDefaultLayout({ id: 'ts.main', panelIds: sidePanel ? ['center', 'side'] : ['center'] })
  const centerLayout = useDefaultLayout({ id: 'ts.center', panelIds: dockOpen ? ['chart', 'dock'] : ['chart'] })

  return (
    <>
      <Rail />
      <div className="flex min-w-0 flex-1 flex-col p-2 pl-0">
        <Group
          id="ts.main"
          orientation="horizontal"
          defaultLayout={mainLayout.defaultLayout}
          onLayoutChanged={mainLayout.onLayoutChanged}
          className="min-h-0 flex-1"
        >
          <Panel id="center" minSize={380}>
            <Group
              id="ts.center"
              orientation="vertical"
              defaultLayout={centerLayout.defaultLayout}
              onLayoutChanged={centerLayout.onLayoutChanged}
            >
              <Panel id="chart" minSize={240}>
                <section className="panel enter enter-1 flex h-full flex-col overflow-hidden rounded-lg">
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
                  <Separator className="h-2" />
                  <Panel id="dock" defaultSize="34%" minSize={160}>
                    <Dock />
                  </Panel>
                </>
              )}
            </Group>
          </Panel>
          {sidePanel && (
            <>
              <Separator className="w-2" />
              <Panel id="side" defaultSize={336} minSize={260} maxSize={560}>
                <aside className="panel enter enter-2 h-full overflow-hidden rounded-lg">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={sidePanel}
                      initial={{ opacity: 0, x: 10 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -10 }}
                      transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
                      className="h-full"
                    >
                      <ErrorBoundary label={SIDE_LABEL[sidePanel]}>
                        <SidePanelBody panel={sidePanel} />
                      </ErrorBoundary>
                    </motion.div>
                  </AnimatePresence>
                </aside>
              </Panel>
            </>
          )}
        </Group>
      </div>
    </>
  )
}

function SidePanelBody({ panel }: { panel: SidePanel }) {
  if (panel === 'watchlist') return <WatchlistPanel />
  if (panel === 'alerts') return <AlertsPanel />
  return <OrderTicket />
}

function DockBody({ tab }: { tab: DockTab }) {
  const fallback = <div className="skeleton m-4 h-[calc(100%-2rem)] rounded-md" />
  if (tab === 'editor')
    return (
      <Suspense fallback={fallback}>
        <ScriptEditor />
      </Suspense>
    )
  if (tab === 'tester')
    return (
      <Suspense fallback={fallback}>
        <StrategyTester />
      </Suspense>
    )
  if (tab === 'trading')
    return (
      <Suspense fallback={fallback}>
        <TradingDock />
      </Suspense>
    )
  return <AlertEventsLog />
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
    <nav aria-label="Workspace" className="flex w-14 shrink-0 flex-col items-center gap-0.5 py-2.5">
      <Mark className="mb-2.5" />
      <RailButton label="Search symbols" shortcut="⌘K" onClick={() => setSearchOpen(true)}>
        <Search />
      </RailButton>
      <RailDivider />
      <RailButton label="Watchlists" active={sidePanel === 'watchlist'} onClick={() => toggleSidePanel('watchlist')} indicator="side">
        <LayoutList />
      </RailButton>
      <RailButton label="Alerts" active={sidePanel === 'alerts'} onClick={() => toggleSidePanel('alerts')} indicator="side" badge={activeAlerts}>
        <Bell />
      </RailButton>
      <RailButton label="Trade (paper)" active={sidePanel === 'trade'} onClick={() => toggleSidePanel('trade')} indicator="side" badge={paper?.openPositions}>
        <ArrowLeftRight />
      </RailButton>
      <RailDivider />
      {DOCK_TABS.map(([id, label, Icon]) => (
        <RailButton key={id} label={label} active={dockOpen && dockTab === id} onClick={() => toggleDock(id)} indicator="dock">
          <Icon />
        </RailButton>
      ))}
      <RailButton label="Trading dashboard" onClick={() => useJournal.getState().setOpen(true)}>
        <LayoutDashboard />
      </RailButton>
      <div className="flex-1" />
      <ModeChip />
      <RailButton label={theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={toggleTheme}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={theme}
            initial={{ rotate: -80, opacity: 0 }}
            animate={{ rotate: 0, opacity: 1 }}
            exit={{ rotate: 80, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
            className="flex"
          >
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

/** The wordless mark: a hairline tile with the chart glyph. One accent stroke, nothing else. */
function Mark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('flex size-8 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface', className)}
    >
      <svg viewBox="0 0 24 24" className="size-[17px] text-accent" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 17l5-6 4 3 6-8 3 3" />
      </svg>
    </span>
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
          'step relative flex size-9 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground [&_svg]:size-[17px]',
          active && 'text-foreground hover:bg-transparent',
        )}
      >
        {active && (
          <motion.span
            layoutId={`rail-${indicator}`}
            className="absolute inset-0 rounded-md border border-border-strong bg-surface-2"
            transition={{ type: 'spring', stiffness: 520, damping: 40 }}
          />
        )}
        <span className="relative flex">{children}</span>
        {badge ? (
          <span className="absolute top-0.5 right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-1 font-mono text-[9.5px] font-semibold text-accent-foreground">
            {badge}
          </span>
        ) : null}
      </button>
    </Tooltip>
  )
}

function RailDivider() {
  return <div className="my-1.5 h-px w-5 bg-border" />
}

function ModeChip() {
  const { data } = useSystemInfo()
  const live = data?.tradingMode === 'live'
  return (
    <Tooltip content={live ? 'Live trading mode' : 'Paper trading — no real orders'} side="right">
      <span
        className={cn(
          'mb-1 rounded-sm border px-1.5 py-px text-[10px] font-medium',
          live ? 'border-down/30 bg-down/10 text-down' : 'border-up/25 bg-up/10 text-up',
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
      <span role="status" aria-label={label} className="mt-1.5 flex size-6 items-center justify-center">
        <span
          className={cn(
            'size-[7px] rounded-full transition-colors',
            status === 'open' ? 'bg-up' : status === 'connecting' ? 'animate-pulse bg-warn' : 'bg-down',
          )}
        />
      </span>
    </Tooltip>
  )
}

/* ---- Bottom dock (desktop) ------------------------------------------------------------------ */

function Dock() {
  const dockTab = useWorkspace((s) => s.dockTab)
  const setDock = useWorkspace((s) => s.setDock)
  return (
    <section className="panel enter enter-3 flex h-full flex-col overflow-hidden rounded-lg" aria-label={DOCK_LABEL[dockTab]}>
      <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-border px-1.5">
        {DOCK_TABS.map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setDock(true, id)}
            aria-pressed={dockTab === id}
            data-dense
            className={cn(
              'relative flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-[12.5px] font-medium transition-colors duration-150',
              dockTab === id ? 'text-foreground' : 'text-muted hover:text-foreground',
            )}
          >
            {dockTab === id && (
              <motion.span layoutId="dock-tab" className="absolute inset-0 rounded-sm bg-surface-2" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />
            )}
            <Icon className="relative size-3.5" />
            <span className="relative">{label}</span>
          </button>
        ))}
        <div className="flex-1" />
        <span className="mr-2 hidden items-center gap-1 text-[11px] text-subtle lg:flex">
          <Kbd>⌘K</Kbd> search
        </span>
        <button
          onClick={() => setDock(false)}
          data-dense
          className="step rounded-sm p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
          aria-label="Close dock"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <ErrorBoundary key={dockTab} label={DOCK_LABEL[dockTab]}>
          <DockBody tab={dockTab} />
        </ErrorBoundary>
      </div>
    </section>
  )
}

/* ---- Phone: one view at a time, with a tab bar at the foot --------------------------------- */

type PhoneView = 'chart' | SidePanel | DockTab

const PHONE_TABS: { id: PhoneView; label: string; icon: typeof CandlestickChart }[] = [
  { id: 'chart', label: 'Chart', icon: CandlestickChart },
  { id: 'watchlist', label: 'Watchlist', icon: LayoutList },
  { id: 'trade', label: 'Trade', icon: ArrowLeftRight },
  { id: 'alerts', label: 'Alerts', icon: Bell },
]

const SIDE_PANELS = new Set<string>(['watchlist', 'alerts', 'trade'])

function PhoneWorkspace() {
  const sidePanel = useWorkspace((s) => s.sidePanel)
  const dockOpen = useWorkspace((s) => s.dockOpen)
  const dockTab = useWorkspace((s) => s.dockTab)
  const { setSidePanel, setDock } = useWorkspace.getState()
  const [moreOpen, setMoreOpen] = useState(false)

  const view: PhoneView = sidePanel ?? (dockOpen ? dockTab : 'chart')

  const go = (next: PhoneView) => {
    if (next === view && next !== 'chart') return show('chart')
    show(next)
  }
  const show = (next: PhoneView) => {
    if (next === 'chart') {
      setSidePanel(null)
      setDock(false)
    } else if (SIDE_PANELS.has(next)) {
      setDock(false)
      setSidePanel(next as SidePanel)
    } else {
      setSidePanel(null)
      setDock(true, next as DockTab)
    }
  }

  const title = view === 'chart' ? null : SIDE_PANELS.has(view) ? SIDE_LABEL[view as SidePanel] : DOCK_LABEL[view as DockTab]

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        {/*
         * The chart stays mounted and keeps its box while another view is up — hidden with
         * `visibility`, never `display`, so switching views never throws away its loaded bars,
         * drawings or scroll position, and never costs a re-fetch on the way back.
         */}
        <section className={cn('absolute inset-0 flex flex-col overflow-hidden', view !== 'chart' && 'invisible')} aria-hidden={view !== 'chart'}>
          <ChartHeader />
          <div className="relative min-h-0 flex-1">
            <ErrorBoundary label="Chart">
              <ChartView />
            </ErrorBoundary>
            <TimeframeQuickSwitch />
          </div>
        </section>

        {view !== 'chart' && (
          <section className="enter absolute inset-0 flex flex-col overflow-hidden bg-background" aria-label={title ?? undefined}>
            <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3">
              <Mark className="size-7" />
              <h1 className="min-w-0 flex-1 truncate text-[14px] font-semibold">{title}</h1>
              <button
                onClick={() => show('chart')}
                data-tap
                aria-label="Back to the chart"
                className="step rounded-md p-2 text-muted hover:bg-surface-2 hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </header>
            <div className="min-h-0 flex-1">
              <ErrorBoundary key={view} label={title ?? 'Panel'}>
                {SIDE_PANELS.has(view) ? <SidePanelBody panel={view as SidePanel} /> : <DockBody tab={view as DockTab} />}
              </ErrorBoundary>
            </div>
          </section>
        )}
      </div>

      <PhoneTabBar view={view} onGo={go} onMore={() => setMoreOpen(true)} />
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} onGo={show} />
    </div>
  )
}

function PhoneTabBar({ view, onGo, onMore }: { view: PhoneView; onGo: (v: PhoneView) => void; onMore: () => void }) {
  const { data: alerts } = useAlerts()
  const activeAlerts = alerts?.filter((a) => a.active).length ?? 0
  const { data: paper } = usePaperAccount()
  const badges: Partial<Record<PhoneView, number | undefined>> = { alerts: activeAlerts, trade: paper?.openPositions }
  const onDockView = !PHONE_TABS.some((t) => t.id === view)

  return (
    <nav
      aria-label="Sections"
      className="grid shrink-0 grid-cols-5 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      {PHONE_TABS.map((t) => {
        const active = view === t.id
        const badge = badges[t.id]
        return (
          <button
            key={t.id}
            onClick={() => onGo(t.id)}
            aria-current={active ? 'page' : undefined}
            className={cn('relative flex h-14 flex-col items-center justify-center gap-1 transition-colors', active ? 'text-accent' : 'text-muted')}
          >
            {active && <span className="absolute inset-x-3 top-0 h-[2px] rounded-full bg-accent" />}
            <span className="relative flex">
              <t.icon className="size-[19px]" />
              {badge ? (
                <span className="absolute -top-1 -right-2 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-1 font-mono text-[9.5px] font-semibold text-accent-foreground">
                  {badge}
                </span>
              ) : null}
            </span>
            <span className="text-[10.5px] font-medium">{t.label}</span>
          </button>
        )
      })}
      <button
        onClick={onMore}
        aria-label="More tools"
        className={cn('flex h-14 flex-col items-center justify-center gap-1 transition-colors', onDockView ? 'text-accent' : 'text-muted')}
      >
        <MoreHorizontal className="size-[19px]" />
        <span className="text-[10.5px] font-medium">More</span>
      </button>
    </nav>
  )
}

function MoreSheet({ open, onOpenChange, onGo }: { open: boolean; onOpenChange: (o: boolean) => void; onGo: (v: PhoneView) => void }) {
  const theme = useWorkspace((s) => s.theme)
  const { toggleTheme, setSettingsOpen, setSearchOpen } = useWorkspace.getState()
  const { data: system } = useSystemInfo()

  const pick = (fn: () => void) => {
    onOpenChange(false)
    fn()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Tools" description="Scripts, backtests and the paper-trading books.">
        <div className="p-2">
          {DOCK_TABS.map(([id, label, Icon]) => (
            <SheetRow key={id} icon={<Icon />} label={label} onClick={() => pick(() => onGo(id))} />
          ))}
          <SheetRow icon={<LayoutDashboard />} label="Trading dashboard" onClick={() => pick(() => useJournal.getState().setOpen(true))} />
          <div className="my-2 h-px bg-border" />
          <SheetRow icon={<Search />} label="Search symbols" onClick={() => pick(() => setSearchOpen(true))} />
          <SheetRow
            icon={theme === 'dark' ? <Sun /> : <Moon />}
            label={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            onClick={() => pick(toggleTheme)}
          />
          <SheetRow icon={<Settings />} label="Settings" onClick={() => pick(() => setSettingsOpen(true))} />
          <p className="px-3 pt-3 pb-1 text-[12px] text-subtle">
            {system?.tradingMode === 'live' ? 'Live trading mode.' : 'Paper trading — simulated fills, no real orders.'}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function SheetRow({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="step flex w-full items-center gap-3 rounded-md px-3 py-3 text-left text-[14px] hover:bg-surface-2 [&_svg]:size-[18px] [&_svg]:text-muted"
    >
      {icon}
      {label}
    </button>
  )
}
