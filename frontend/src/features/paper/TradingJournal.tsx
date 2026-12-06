/** Full-screen paper trading dashboard: stats, wins vs losses, calendar, breakdowns and history. */
import NumberFlow from '@number-flow/react'
import { ArrowLeftRight, CalendarDays, LayoutDashboard, ListOrdered, Trophy, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'

import { EquityChart } from '@/features/backtest/EquityChart'
import { formatMoney, formatPercent, formatQty, formatRatio, tone } from '@/features/backtest/format'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol } from '@/shared/lib/format'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Select } from '@/shared/ui/overlays'

import { useLivePositions, usePaperTrades } from './api'
import { formatDuration } from './calc'
import { HistoryTable } from './HistoryTable'
import { type Bucket, closedMs, computeJournal, dayKey, filterTrades, group, type Group, type JournalStats, type Period, PERIOD_LABEL, periodStart, roe } from './journal'
import { BucketBars, DistributionChart, PnlCalendar } from './JournalCharts'
import { type JournalTab, useJournal } from './journalStore'
import { ResetAccountButton } from './ResetAccountDialog'
import type { PaperTrade } from './types'

const dayTitle = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

export default function TradingJournal() {
  const j = useJournal()
  const close = () => j.setOpen(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[role=dialog]') && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const { data: allTrades = [], isLoading } = usePaperTrades()
  const { account, equity, unrealized, positions } = useLivePositions()
  const [day, setDay] = useState<string | null>(null)

  const filters = { period: j.period, symbol: j.symbol, side: j.side }
  const trades = useMemo(() => filterTrades(allTrades, filters), [allTrades, filters.period, filters.symbol, filters.side]) // eslint-disable-line react-hooks/exhaustive-deps
  const stats = useMemo(() => {
    const start = periodStart(j.period)
    // Equity at the start of the period: every earlier trade's P&L (all symbols and sides).
    const before = start === null ? 0 : allTrades.filter((t) => closedMs(t) < start).reduce((s, t) => s + t.netPnl, 0)
    return computeJournal(trades, account?.initialBalance ?? 0, before)
  }, [trades, allTrades, account?.initialBalance, j.period])
  const symbols = useMemo(() => [...new Set(allTrades.map((t) => t.symbol))].sort(), [allTrades])
  const dayTrades = useMemo(() => (day ? trades.filter((t) => dayKey(closedMs(t)) === day) : trades), [trades, day])

  const tabs: [JournalTab, string, typeof LayoutDashboard][] = [
    ['overview', 'Overview', LayoutDashboard],
    ['calendar', 'Calendar', CalendarDays],
    ['trades', `Trades · ${trades.length}`, ListOrdered],
  ]

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] sm:p-3"
      onPointerDown={(e) => e.target === e.currentTarget && close()}
    >
      <motion.section
        initial={{ y: 12, scale: 0.99 }}
        animate={{ y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 36 }}
        className="panel flex h-full flex-col overflow-hidden rounded-none border-0 sm:rounded-lg sm:border"
        role="region"
        aria-label="Trading dashboard"
      >
        {/* Header */}
        <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-3 py-2.5 sm:px-5 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-2 text-accent">
              <LayoutDashboard className="size-4" />
            </span>
            <div>
              <h2 className="flex items-center gap-2 text-[14px] font-semibold">
                Trading dashboard <span className="rounded-sm border border-up/25 bg-up/10 px-1.5 py-px text-[10.5px] font-medium text-up">Paper</span>
              </h2>
              <p className="hidden text-[11px] text-subtle lg:block">Closed trades only, in your local time · unrealized P&amp;L is shown separately</p>
            </div>
          </div>
          <div className="hidden flex-1 sm:block" />
          {account && (
            <div className="no-scrollbar order-last flex w-full items-center gap-4 overflow-x-auto text-[11px] sm:order-none sm:w-auto">
              <HeaderStat label="Equity">{equity === null ? '—' : <NumberFlow value={equity} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} />}</HeaderStat>
              <HeaderStat label="Available">{formatMoney(account.available)}</HeaderStat>
              <HeaderStat label={`Unrealized · ${positions.length} open`} className={tone(unrealized)}>
                {formatMoney(unrealized, true)}
              </HeaderStat>
              <HeaderStat label="Since start" className={tone(equity === null ? null : equity - account.initialBalance)}>
                {formatPercent(equity === null ? null : (equity / account.initialBalance - 1) * 100)}
              </HeaderStat>
              <ResetAccountButton initial={account.initialBalance} feeRate={account.feeRate} />
            </div>
          )}
          <button onClick={close} data-tap className="step order-1 shrink-0 rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-foreground sm:order-none" aria-label="Close dashboard">
            <X className="size-4" />
          </button>
        </header>

        {/* Tabs & filters */}
        <div className="no-scrollbar flex shrink-0 items-center gap-2 overflow-x-auto border-b border-border px-3 py-2 sm:flex-wrap sm:overflow-visible sm:px-5">
          {tabs.map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => j.setTab(id)}
              className={cn(
                'relative flex h-8 shrink-0 items-center gap-1.5 rounded-sm px-3 text-[12px] font-medium whitespace-nowrap transition-colors duration-150',
                j.tab === id ? 'text-foreground' : 'text-muted hover:text-foreground',
              )}
            >
              {j.tab === id && <motion.span layoutId="journal-tab" className="absolute inset-0 rounded-sm bg-surface-2" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <Icon className="relative size-3.5" />
              <span className="relative">{label}</span>
            </button>
          ))}
          <div className="flex-1" />
          <div className="flex h-8 shrink-0 items-center rounded-md bg-surface-2/60 p-0.5" role="radiogroup" aria-label="Period">
            {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
              <button
                key={p}
                role="radio"
                aria-checked={j.period === p}
                onClick={() => j.setFilters({ period: p })}
                className={cn('relative h-7 rounded-sm px-2.5 text-[11px] font-medium', j.period === p ? 'text-foreground' : 'text-muted hover:text-foreground')}
              >
                {j.period === p && <motion.span layoutId="journal-period" className="absolute inset-0 rounded-sm border border-border-strong bg-elevated" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                <span className="relative">{PERIOD_LABEL[p]}</span>
              </button>
            ))}
          </div>
          <Select
            className="h-8 w-36 shrink-0 text-[12px] sm:w-44"
            value={j.symbol ?? '*'}
            onValueChange={(v) => j.setFilters({ symbol: v === '*' ? null : v })}
            options={[{ value: '*', label: 'All symbols' }, ...symbols.map((s) => ({ value: s, label: displaySymbol(s) }))]}
          />
          <Select
            className="h-8 w-32 shrink-0 text-[12px]"
            value={j.side}
            onValueChange={(v) => j.setFilters({ side: v as typeof j.side })}
            options={[
              { value: 'all', label: 'Long & short' },
              { value: 'long', label: 'Long only' },
              { value: 'short', label: 'Short only' },
            ]}
          />
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1">
          {isLoading ? (
            <div className="skeleton m-4 h-[calc(100%-2rem)] rounded-md" />
          ) : !allTrades.length ? (
            <NoTrades onTrade={close} />
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={j.tab} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14 }} className="h-full">
                {j.tab === 'overview' && <Overview s={stats} onOpenTrade={close} />}
                {j.tab === 'calendar' && (
                  <div className="h-full overflow-y-auto p-3 sm:p-5">
                    <PnlCalendar
                      daily={stats.daily}
                      onPickDay={(k) => {
                        setDay(k)
                        j.setTab('trades')
                      }}
                    />
                  </div>
                )}
                {j.tab === 'trades' && (
                  <div className="flex h-full flex-col">
                    {day && (
                      <div className="flex items-center gap-2 px-4 pt-2 text-[12px]">
                        <span className="rounded-sm border border-accent/30 bg-accent/10 px-2 py-1 text-accent">
                          {dayTitle.format(new Date(`${day}T00:00:00`))}
                          <button onClick={() => setDay(null)} className="ml-2 hover:text-foreground" aria-label="Show all days">
                            ×
                          </button>
                        </span>
                      </div>
                    )}
                    <div className="min-h-0 flex-1">
                      <HistoryTable trades={dayTrades} symbolFilter={false} onOpen={close} />
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </motion.section>
    </motion.div>
  )
}

/* ---- Overview --------------------------------------------------------------------------------- */

function Overview({ s, onOpenTrade }: { s: JournalStats; onOpenTrade: () => void }) {
  const syncId = useId()
  const [breakdown, setBreakdown] = useState<'symbol' | 'side' | 'leverage' | 'margin' | 'exit'>('symbol')
  if (!s.trades) return <p className="p-10 text-center text-sm text-muted">No closed trades match these filters.</p>
  const side = (k: 'long' | 'short', label: string): Bucket => ({ key: k, label, ...group(s.ordered.filter((t) => t.side === k)) })
  const breakdowns: Record<typeof breakdown, Bucket[]> = {
    symbol: s.symbols.map((b) => ({ ...b, label: displaySymbol(b.key) })),
    side: [side('long', 'Long'), side('short', 'Short')],
    leverage: s.leverage,
    margin: s.modes,
    exit: s.reasons,
  }

  return (
    <div className="@container h-full overflow-y-auto p-3 sm:p-4">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2 @min-[680px]:grid-cols-4 @min-[1250px]:grid-cols-8">
          <Kpi label="Net P&L" tone={tone(s.net)} sub={`${formatPercent(s.returnPct)} on ${formatMoney(s.startEquity)}`}>
            {formatMoney(s.net, true)}
          </Kpi>
          <Kpi label="Win rate" sub={`${s.wins} W · ${s.losses} L${s.breakeven ? ` · ${s.breakeven} BE` : ''}`}>
            {s.winRate === null ? '—' : <NumberFlow value={s.winRate / 100} format={{ style: 'percent', maximumFractionDigits: 1 }} />}
          </Kpi>
          <Kpi label="Profit factor" sub="gross profit ÷ gross loss">
            {s.profitFactor === null ? (s.grossProfit > 0 ? '∞' : '—') : formatRatio(s.profitFactor)}
          </Kpi>
          <Kpi label="Expectancy" tone={tone(s.expectancy)} sub="average P&L per trade">
            {formatMoney(s.expectancy, true)}
          </Kpi>
          <Kpi label="Payoff ratio" sub="avg win ÷ avg loss">
            {formatRatio(s.payoff)}
          </Kpi>
          <Kpi label="Max drawdown" tone={s.maxDrawdown ? 'text-down' : undefined} sub={formatPercent(-s.maxDrawdownPct)}>
            {formatMoney(-s.maxDrawdown)}
          </Kpi>
          <Kpi label="Trades" sub={`avg ROE ${formatPercent(s.avgRoe)}`}>
            {s.trades}
          </Kpi>
          <Kpi label="Fees paid" sub={s.grossProfit ? `${((s.fees / s.grossProfit) * 100).toFixed(1)}% of gross profit` : undefined}>
            {formatMoney(s.fees)}
          </Kpi>
        </div>

        <div className="grid grid-cols-1 gap-3 @min-[960px]:grid-cols-[2fr_1fr]">
          <Card title="Equity (realized)" className="h-[300px]">
            {s.equity.length > 1 ? <EquityChart data={s.equity} initial={s.startEquity} syncId={syncId} /> : <Placeholder>Not enough trades for a curve.</Placeholder>}
          </Card>
          <Card title="Wins vs losses">
            <WinsLosses s={s} />
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-3 @min-[620px]:grid-cols-2 @min-[1000px]:grid-cols-3">
          <Card title="P&L distribution" hint="trades per P&L range" className="h-[230px]">
            <DistributionChart bins={s.distribution} />
          </Card>
          <Card title="By weekday" hint="net P&L, by close time" className="h-[230px]">
            <BucketBars data={s.weekday} />
          </Card>
          <Card title="By hour of day" hint="net P&L, by close time" className="h-[230px]">
            <BucketBars data={s.hour.map((h) => ({ ...h, label: h.key }))} interval={2} />
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-3 @min-[620px]:grid-cols-2 @min-[1000px]:grid-cols-3">
          <Card title="Best trades" icon={<Trophy className="size-3.5 text-up" />}>
            <TradeList trades={s.best} empty="No winning trades." onOpen={onOpenTrade} />
          </Card>
          <Card title="Worst trades">
            <TradeList trades={s.worst} empty="No losing trades." onOpen={onOpenTrade} />
          </Card>
          <Card
            title="Breakdown"
            right={
              <div className="flex rounded-md bg-surface-2/60 p-0.5 text-[10px]">
                {(['symbol', 'side', 'leverage', 'margin', 'exit'] as const).map((k) => (
                  <button key={k} onClick={() => setBreakdown(k)} className={cn('rounded px-1.5 py-0.5 font-medium capitalize', breakdown === k ? 'border border-border-strong bg-elevated text-foreground' : 'text-muted')}>
                    {k}
                  </button>
                ))}
              </div>
            }
          >
            <BreakdownTable rows={breakdowns[breakdown]} />
          </Card>
        </div>
      </div>
    </div>
  )
}

function WinsLosses({ s }: { s: JournalStats }) {
  const n = s.trades || 1
  const rows: [string, ReactNode, ReactNode][] = [
    ['Trades', s.wins, s.losses],
    ['Total', formatMoney(s.grossProfit, true), formatMoney(-s.grossLoss)],
    ['Average', formatMoney(s.avgWin, true), formatMoney(s.avgLoss)],
    ['Largest', formatMoney(s.largestWin, true), formatMoney(s.largestLoss)],
    ['Avg hold', formatDuration(s.avgHoldWin), formatDuration(s.avgHoldLoss)],
  ]
  return (
    <div className="space-y-3">
      <div>
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
          {s.wins > 0 && <div className="rounded-l-full bg-up" style={{ width: `${(s.wins / n) * 100}%` }} />}
          {s.breakeven > 0 && <div className="bg-subtle" style={{ width: `${(s.breakeven / n) * 100}%` }} />}
          {s.losses > 0 && <div className="rounded-r-full bg-down" style={{ width: `${(s.losses / n) * 100}%` }} />}
        </div>
        <div className="mt-1 flex justify-between text-[11px]">
          <span>
            <span className="inline-block size-2 rounded-full bg-up" /> {((s.wins / n) * 100).toFixed(1)}% won
          </span>
          <span>
            {((s.losses / n) * 100).toFixed(1)}% lost <span className="inline-block size-2 rounded-full bg-down" />
          </span>
        </div>
      </div>
      <table className="w-full text-[12px]">
        <thead>
          <tr className="text-[11px] font-medium text-subtle">
            <th />
            <th className="pb-1 text-right font-semibold">Wins</th>
            <th className="pb-1 text-right font-semibold">Losses</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, w, l]) => (
            <tr key={label} className="border-t border-border/50">
              <td className="py-1.5 text-muted">{label}</td>
              <td className="tabular py-1.5 text-right font-mono">{w}</td>
              <td className="tabular py-1.5 text-right font-mono">{l}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid grid-cols-3 gap-1.5 text-center">
        <MiniStat label="Best run">{s.bestStreak} W</MiniStat>
        <MiniStat label="Worst run">{s.worstStreak} L</MiniStat>
        <MiniStat label="Now">
          {s.currentStreak === 0 ? '—' : s.currentStreak > 0 ? <span className="text-up">{s.currentStreak} W</span> : <span className="text-down">{-s.currentStreak} L</span>}
        </MiniStat>
      </div>
    </div>
  )
}

function TradeList({ trades, empty, onOpen }: { trades: PaperTrade[]; empty: string; onOpen: () => void }) {
  if (!trades.length) return <p className="py-6 text-center text-[12px] text-muted">{empty}</p>
  return (
    <ul className="space-y-1">
      {trades.map((t) => (
        <li key={t.id}>
          <button
            onClick={() => {
              useWorkspace.getState().setSymbol(t.symbol)
              useWorkspace.getState().focusChart(new Date(t.openedAt).getTime())
              onOpen()
            }}
            className="step flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[12px] hover:bg-surface-2"
            title={t.note || 'Show on chart'}
          >
            <span className={cn('h-6 w-0.5 rounded-full', t.side === 'long' ? 'bg-up' : 'bg-down')} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{displaySymbol(t.symbol)}</span>
              <span className="text-[10px] text-muted">
                {t.side} {t.leverage}× · {formatQty(t.quantity)} · {new Date(t.closedAt).toLocaleDateString()}
              </span>
            </span>
            <span className={cn('tabular text-right font-mono', tone(t.netPnl))}>
              {formatMoney(t.netPnl, true)}
              <span className="block text-[10px] opacity-75">{formatPercent(roe(t))}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function BreakdownTable({ rows }: { rows: (Group & { key: string; label: string })[] }) {
  const shown = rows.filter((r) => r.trades > 0)
  if (!shown.length) return <p className="py-6 text-center text-[12px] text-muted">Nothing to break down.</p>
  return (
    <div className="max-h-56 overflow-y-auto">
      <table className="w-full text-[12px]">
        <thead className="sticky top-0 bg-surface">
          <tr className="text-[11px] font-medium text-subtle">
            <th className="pb-1 text-left font-semibold" />
            <th className="pb-1 text-right font-semibold">Trades</th>
            <th className="pb-1 text-right font-semibold">Win</th>
            <th className="pb-1 text-right font-semibold">PF</th>
            <th className="pb-1 text-right font-semibold">Net</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.key} className="border-t border-border/50">
              <td className="max-w-28 truncate py-1.5 font-medium">{r.label}</td>
              <td className="tabular py-1.5 text-right font-mono">{r.trades}</td>
              <td className="tabular py-1.5 text-right font-mono">{r.winRate === null ? '—' : `${r.winRate.toFixed(0)}%`}</td>
              <td className="tabular py-1.5 text-right font-mono">{formatRatio(r.profitFactor)}</td>
              <td className={cn('tabular py-1.5 text-right font-mono', tone(r.net))}>{formatMoney(r.net, true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/* ---- bits -------------------------------------------------------------------------------------- */

function NoTrades({ onTrade }: { onTrade: () => void }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="max-w-sm text-center">
        <span className="mx-auto mb-3 flex size-10 items-center justify-center rounded-md border border-accent/30 bg-accent/10 text-accent">
          <LayoutDashboard className="size-5" />
        </span>
        <p className="font-medium">No closed trades yet</p>
        <p className="mt-1.5 text-[12px] text-muted">Stats appear here once you close a paper trade. Open one from the Trade panel or by right-clicking the chart.</p>
        <Button
          className="mt-4"
          size="sm"
          variant="secondary"
          onClick={() => {
            useWorkspace.getState().openSidePanel('trade')
            onTrade()
          }}
        >
          <ArrowLeftRight className="size-3.5" /> Open Trade panel
        </Button>
      </div>
    </div>
  )
}

function HeaderStat({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className="shrink-0 text-right">
      <p className="text-[11px] font-medium whitespace-nowrap text-subtle">{label}</p>
      <p className={cn('tabular font-mono text-[13px] font-semibold', className)}>{children}</p>
    </div>
  )
}

function Kpi({ label, sub, tone: toneClass, children }: { label: string; sub?: string; tone?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-md border border-border bg-surface-2/40 px-3 py-2">
      <p className="truncate text-[11px] font-medium text-subtle">{label}</p>
      <p className={cn('tabular truncate font-mono text-[17px] font-semibold', toneClass ?? 'text-foreground')}>{children}</p>
      {sub && <p className="tabular truncate text-[10px] text-muted">{sub}</p>}
    </div>
  )
}

function MiniStat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-sm bg-surface-2/50 px-2 py-1.5">
      <p className="text-[11px] font-medium text-subtle">{label}</p>
      <p className="tabular font-mono text-[12px] font-semibold">{children}</p>
    </div>
  )
}

function Card({ title, hint, icon, right, className, children }: { title: string; hint?: string; icon?: ReactNode; right?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-md border border-border bg-surface-2/30 p-3', className)}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
          {icon}
          {title}
          {hint && <span className="font-normal tracking-normal text-subtle normal-case">· {hint}</span>}
        </h3>
        {right}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  )
}

function Placeholder({ children }: { children: ReactNode }) {
  return <p className="flex h-full items-center justify-center text-[12px] text-muted">{children}</p>
}
