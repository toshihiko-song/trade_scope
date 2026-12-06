/** Strategy tester: runs a strategy() script over history on the chart's symbol and timeframe. */
import NumberFlow from '@number-flow/react'
import { AlertTriangle, CandlestickChart, Code2, FlaskConical, Loader2, Plus } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useId, useMemo, useState, type ReactNode } from 'react'

import { TF_LABEL } from '@/features/chart/period'
import { ScriptRunError, useScripts } from '@/features/scripts/api'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol, pricePrecision } from '@/shared/lib/format'
import type { Timeframe } from '@/shared/lib/types'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Select, Tooltip } from '@/shared/ui/overlays'

import { useBacktest } from './api'
import { EquityChart } from './EquityChart'
import { formatMoney, formatPercent, formatRatio, tone } from './format'
import { InputsDialog } from './InputsDialog'
import { PerformanceTable } from './PerformanceTable'
import { PropertiesPopover } from './PropertiesPopover'
import { isStrategySource, useTester } from './store'
import { TradesTable } from './TradesTable'
import { type BacktestResult, RANGE_DAYS, type RangeKey } from './types'

type Tab = 'overview' | 'performance' | 'trades'
const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export default function StrategyTester() {
  const { data: scripts = [], isLoading: scriptsLoading } = useScripts()
  const strategies = useMemo(() => scripts.filter((s) => isStrategySource(s.source)), [scripts])
  const { scriptId, range, overrides: allOverrides, inputs: allInputs, setScript, setRange, setOverrides, setInputs } = useTester()
  const selected = strategies.find((s) => s.id === scriptId) ?? strategies[0]
  const symbol = useWorkspace((s) => s.symbol)
  const timeframe = useWorkspace((s) => s.timeframe)
  const studies = useWorkspace((s) => s.studies)
  const study = selected ? studies.find((s) => s.scriptId === selected.id) : undefined
  const overrides = useMemo(() => (selected ? (allOverrides[selected.id] ?? {}) : {}), [allOverrides, selected])
  const [tab, setTab] = useState<Tab>('overview')
  // Tester inputs win; otherwise use the settings of the copy on the chart, otherwise the script defaults.
  const inputs = useMemo(() => (selected ? (allInputs[selected.id] ?? study?.inputs ?? {}) : {}), [allInputs, selected, study])

  const params = selected
    ? { scriptId: selected.id, version: selected.updatedAt, symbol, timeframe, inputs, range, overrides }
    : null
  const q = useBacktest(params)
  const result = q.data
  const stale = q.isFetching && q.isPlaceholderData

  if (scriptsLoading) return <div className="skeleton m-4 h-[calc(100%-2rem)] rounded-md" />
  if (!selected) return <NoStrategies />

  return (
    <div className="@container flex h-full min-h-0 flex-col">
      {/* Controls */}
      <div className="no-scrollbar flex shrink-0 items-center gap-2 overflow-x-auto border-b border-border px-2 py-2 sm:flex-wrap sm:overflow-visible sm:px-3">
        <Select
          className="h-8 w-44 shrink-0 text-[12px] sm:w-56"
          value={String(selected.id)}
          onValueChange={(v) => setScript(Number(v))}
          options={strategies.map((s) => ({ value: String(s.id), label: s.name }))}
        />
        <span className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-surface-2/60 px-2.5 text-[12px] whitespace-nowrap text-muted">
          <span className="font-medium text-foreground">{displaySymbol(symbol)}</span>·<span>{TF_LABEL[timeframe as Timeframe] ?? timeframe}</span>
        </span>
        <div className="flex h-8 shrink-0 items-center rounded-md bg-surface-2/60 p-0.5" role="radiogroup" aria-label="Backtest range">
          {(Object.keys(RANGE_DAYS) as RangeKey[]).map((r) => (
            <button
              key={r}
              role="radio"
              aria-checked={range === r}
              onClick={() => setRange(r)}
              className={cn('relative h-7 rounded-sm px-2 text-[11px] font-medium transition-colors', range === r ? 'text-foreground' : 'text-muted hover:text-foreground')}
            >
              {range === r && <motion.span layoutId="tester-range" className="absolute inset-0 rounded-sm border border-border-strong bg-elevated" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
              <span className="relative">{r === 'MAX' ? 'Max' : r}</span>
            </button>
          ))}
        </div>
        <InputsDialog
          key={selected.id}
          title={selected.name}
          specs={result?.scriptId === selected.id ? result.inputs : null}
          values={inputs}
          onApply={(v) => setInputs(selected.id, v ?? {})}
        />
        <PropertiesPopover effective={result?.settings ?? null} overrides={overrides} onChange={(o) => setOverrides(selected.id, o)} />
        <div className="flex-1" />
        {q.isFetching && (
          <span className="flex items-center gap-1.5 text-[11px] text-muted">
            <Loader2 className="size-3.5 animate-spin" /> Simulating…
          </span>
        )}
        <Tooltip content="Open in the Pine editor">
          <Button size="sm" variant="ghost" onClick={() => useWorkspace.getState().openEditor(selected.id)} aria-label="Edit strategy">
            <Code2 className="size-3.5" />
          </Button>
        </Tooltip>
        {study ? (
          <span className="flex h-8 items-center gap-1.5 px-1 text-[11px] text-muted">
            <CandlestickChart className="size-3.5 text-accent" /> Trades on chart
          </span>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => useWorkspace.getState().addStudy(selected.id, selected.name)}>
            <Plus className="size-3.5" /> Show trades on chart
          </Button>
        )}
      </div>

      {/* Body */}
      <div className={cn('min-h-0 flex-1 transition-opacity duration-300', stale && 'opacity-60')}>
        {q.error ? (
          <ErrorState error={q.error} />
        ) : !result ? (
          <Loading />
        ) : (
          <Results result={result} tab={tab} setTab={setTab} symbol={symbol} />
        )}
      </div>
    </div>
  )
}

function Results({ result, tab, setTab, symbol }: { result: BacktestResult; tab: Tab; setTab: (t: Tab) => void; symbol: string }) {
  const s = result.summary
  const syncId = useId()
  const precision = useMemo(() => pricePrecision(symbol, result.trades.slice(-50).map((t) => t.entryPrice)), [symbol, result.trades])
  const tabs: [Tab, string][] = [
    ['overview', 'Overview'],
    ['performance', 'Performance'],
    ['trades', `Trades · ${result.trades.length}`],
  ]
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto px-2 pt-2 sm:px-3">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cn(
              'relative h-7 shrink-0 rounded-sm px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors duration-150',
              tab === id ? 'text-foreground' : 'text-muted hover:text-foreground',
            )}
          >
            {tab === id && <motion.span layoutId="tester-tab" className="absolute inset-0 rounded-sm bg-surface-2" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
            <span className="relative">{label}</span>
          </button>
        ))}
        <div className="flex-1" />
        {result.warnings.length > 0 && (
          <Tooltip content={result.warnings.join(' · ')}>
            <span className="flex items-center gap-1 text-[11px] text-warn">
              <AlertTriangle className="size-3.5" /> {result.warnings.length}
            </span>
          </Tooltip>
        )}
        {s.startTime !== null && s.endTime !== null && (
          <span className="tabular ml-2 hidden text-[11px] whitespace-nowrap text-subtle @min-[760px]:inline">
            {dateFmt.format(s.startTime)} → {dateFmt.format(s.endTime)} · {s.bars.toLocaleString()} bars
          </span>
        )}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16 }}
          className="min-h-0 flex-1"
        >
          {tab === 'overview' && (
            <div className="flex h-full min-h-0 flex-col gap-2 p-2 pt-2 sm:p-3">
              <div className="grid shrink-0 grid-cols-2 gap-2 @min-[560px]:grid-cols-4 @min-[1150px]:grid-cols-8">
                <Kpi label="Net profit" tone={tone(s.all.netProfit)} sub={formatPercent(s.all.netProfitPercent)}>
                  <NumberFlow value={s.all.netProfit} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' }} />
                </Kpi>
                <Kpi label="Max drawdown" tone="text-down" sub={formatPercent(-s.maxDrawdownPercent)}>
                  <NumberFlow value={-s.maxDrawdown} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} />
                </Kpi>
                <Kpi label="Profit factor" sub={`Sharpe ${formatRatio(s.sharpe)}`}>
                  {s.all.profitFactor === null ? '—' : <NumberFlow value={s.all.profitFactor} format={{ maximumFractionDigits: 2, minimumFractionDigits: 2 }} />}
                </Kpi>
                <Kpi label="Win rate" sub={`${s.all.winningTrades} won · ${s.all.losingTrades} lost`}>
                  {s.all.percentProfitable === null ? '—' : <NumberFlow value={s.all.percentProfitable / 100} format={{ style: 'percent', maximumFractionDigits: 1 }} />}
                </Kpi>
                <Kpi label="Closed trades" sub={s.openTrades ? `${s.openTrades} open · ${formatMoney(s.openPnl, true)}` : 'none open'}>
                  <NumberFlow value={s.all.totalTrades} />
                </Kpi>
                <Kpi label="Avg trade" tone={tone(s.all.avgTrade)} sub={formatPercent(s.all.avgTradePercent)}>
                  {formatMoney(s.all.avgTrade, true)}
                </Kpi>
                <Kpi label="Final equity" sub={`from ${formatMoney(result.settings.initialCapital)}`}>
                  {formatMoney(s.finalEquity)}
                </Kpi>
                <Kpi label="Buy & hold" tone={tone(s.buyHoldReturn)} sub={formatMoney(s.buyHoldReturn, true)}>
                  {formatPercent(s.buyHoldReturnPercent)}
                </Kpi>
              </div>
              <div className="min-h-[150px] min-w-0 flex-1 rounded-md border border-border bg-surface-2/30 p-2">
                {result.equity.length > 1 ? (
                  <EquityChart data={result.equity} initial={result.settings.initialCapital} syncId={syncId} />
                ) : (
                  <p className="p-6 text-center text-sm text-muted">Not enough bars in this range to draw an equity curve.</p>
                )}
              </div>
            </div>
          )}
          {tab === 'performance' && <PerformanceTable summary={s} />}
          {tab === 'trades' && <TradesTable trades={result.trades} precision={precision} />}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

function Kpi({ label, sub, tone: toneClass, children }: { label: string; sub?: string; tone?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-md border border-border bg-surface-2/40 px-3 py-1.5">
      <p className="truncate text-[11px] font-medium text-subtle">{label}</p>
      <p className={cn('tabular truncate font-mono text-[15px] font-semibold', toneClass ?? 'text-foreground')}>{children}</p>
      {sub && <p className="tabular truncate text-[10px] text-muted">{sub}</p>}
    </div>
  )
}

function Loading() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <div className="flex h-6 items-end gap-1.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <motion.span
            key={i}
            className="h-6 w-1.5 origin-bottom rounded-full bg-accent/80"
            animate={{ scaleY: [0.3, 1, 0.3] }}
            transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.12, ease: 'easeInOut' }}
          />
        ))}
      </div>
      <p className="text-[12px] text-muted">Loading history and simulating trades…</p>
      <p className="text-[11px] text-subtle">Long ranges take a little longer the first time; bars are cached afterwards.</p>
    </div>
  )
}

function ErrorState({ error }: { error: Error }) {
  const pine = error instanceof ScriptRunError ? error.error : null
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="max-w-md rounded-md border border-down/30 bg-down/10 p-4 text-[12px]">
        <p className="flex items-center gap-1.5 font-medium text-down">
          <AlertTriangle className="size-4" /> {pine ? `Script error${pine.line ? ` on line ${pine.line}` : ''}` : 'Backtest failed'}
        </p>
        <p className="mt-1.5 text-muted">{pine?.message ?? error.message}</p>
      </div>
    </div>
  )
}

function NoStrategies() {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="max-w-md text-center">
        <span className="mx-auto mb-3 flex size-10 items-center justify-center rounded-md border border-accent/30 bg-accent/10 text-accent">
          <FlaskConical className="size-5" />
        </span>
        <p className="font-medium">No strategy scripts yet</p>
        <p className="mt-1.5 text-[12px] text-muted">
          The tester runs scripts declared with <code className="font-mono text-foreground">strategy()</code> that place orders with{' '}
          <code className="font-mono text-foreground">strategy.entry</code> / <code className="font-mono text-foreground">strategy.exit</code>. Indicators only draw, so
          there is nothing to trade.
        </p>
        <Button className="mt-4" size="sm" variant="secondary" onClick={() => useWorkspace.getState().openEditor(null)}>
          <Code2 className="size-3.5" /> Open Pine editor
        </Button>
      </div>
    </div>
  )
}
