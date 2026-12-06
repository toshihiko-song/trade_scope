/** Closed paper trades: filter wins or losses, sort, keep notes. Click a row to see it on the chart. */
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDown, Download, NotebookPen } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { formatMoney, formatPercent, formatQty, tone } from '@/features/backtest/format'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol, formatPrice, pricePrecision } from '@/shared/lib/format'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Textarea } from '@/shared/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/overlays'

import { useUpdateTrade } from './api'
import { formatDuration, REASON } from './calc'
import { closedMs, holdSeconds, roe } from './journal'
import { Empty, SymbolCell } from './PositionsTable'
import type { PaperTrade } from './types'

const COLS =
  'grid grid-cols-[120px_minmax(130px,1.2fr)_minmax(70px,0.6fr)_minmax(90px,0.8fr)_minmax(90px,0.8fr)_minmax(70px,0.6fr)_minmax(110px,1fr)_96px_60px_minmax(120px,1.2fr)] items-center gap-x-3'
const timeFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })

type Outcome = 'all' | 'wins' | 'losses'
type Sort = 'time' | 'pnl' | 'roe' | 'held'

interface Props {
  trades: PaperTrade[]
  /** Show the "All symbols / this symbol" switch (the dock); the dashboard filters on its own. */
  symbolFilter?: boolean
  /** Called after a row opens its trade on the chart (the dashboard closes itself). */
  onOpen?: () => void
}

export function HistoryTable({ trades, symbolFilter = true, onOpen }: Props) {
  const symbol = useWorkspace((s) => s.symbol)
  const [onlySymbol, setOnlySymbol] = useState(false)
  const [outcome, setOutcome] = useState<Outcome>('all')
  const [sort, setSort] = useState<Sort>('time')
  const rows = useMemo(() => {
    const filtered = trades.filter(
      (t) => (!onlySymbol || t.symbol === symbol) && (outcome === 'all' || (outcome === 'wins' ? t.netPnl > 0 : t.netPnl < 0)),
    )
    const key = { time: closedMs, pnl: (t: PaperTrade) => t.netPnl, roe, held: holdSeconds }[sort]
    return filtered.sort((a, b) => key(b) - key(a))
  }, [trades, onlySymbol, symbol, outcome, sort])
  const wins = trades.filter((t) => t.netPnl > 0).length
  const losses = trades.filter((t) => t.netPnl < 0).length
  const scrollRef = useRef<HTMLDivElement>(null)
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scrollRef.current, estimateSize: () => 44, overscan: 12 })

  const SortHead = ({ k, children, right }: { k: Sort; children: React.ReactNode; right?: boolean }) => (
    <button onClick={() => setSort(k)} className={cn('flex items-center gap-0.5 hover:text-foreground', right && 'justify-end', sort === k && 'text-foreground')}>
      {children}
      {sort === k && <ArrowDown className="size-3" />}
    </button>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="no-scrollbar flex shrink-0 items-center gap-2 overflow-x-auto px-3 py-2 sm:flex-wrap sm:overflow-visible sm:px-4">
        <Toggle
          value={outcome}
          onChange={setOutcome}
          options={[
            ['all', `All · ${trades.length}`],
            ['wins', `Wins · ${wins}`],
            ['losses', `Losses · ${losses}`],
          ]}
        />
        {symbolFilter && (
          <Toggle
            value={onlySymbol ? 'one' : 'all'}
            onChange={(v) => setOnlySymbol(v === 'one')}
            options={[
              ['all', 'All symbols'],
              ['one', displaySymbol(symbol)],
            ]}
          />
        )}
        <span className="shrink-0 whitespace-nowrap text-[11px] text-subtle">
          {rows.length} shown · <span className={tone(rows.reduce((s, t) => s + t.netPnl, 0))}>{formatMoney(rows.reduce((s, t) => s + t.netPnl, 0), true)}</span>
        </span>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" className="h-7 text-[11px]" disabled={!rows.length} onClick={() => exportCsv(rows)}>
          <Download className="size-3.5" /> CSV
        </Button>
      </div>
      {!rows.length ? (
        <Empty>{trades.length ? 'No trades match this filter.' : 'No closed trades yet. Closed positions, stops, targets and liquidations are listed here.'}</Empty>
      ) : (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
          <div className="min-w-[1150px]">
            <div className={cn(COLS, 'sticky top-0 z-10 border-y border-border bg-surface px-4 py-2 text-[11px] font-medium text-subtle')}>
              <SortHead k="time">Closed</SortHead>
              <span>Symbol</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Entry</span>
              <span className="text-right">Exit</span>
              <span className="text-right">Fees</span>
              <span className="flex justify-end gap-2">
                <SortHead k="pnl" right>
                  P&amp;L
                </SortHead>
                <SortHead k="roe" right>
                  ROE
                </SortHead>
              </span>
              <span>Exit</span>
              <SortHead k="held" right>
                Held
              </SortHead>
              <span>Note</span>
            </div>
            <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
              {virtual.getVirtualItems().map((v) => {
                const t = rows[v.index]
                const precision = pricePrecision(t.symbol, [t.entryPrice, t.exitPrice])
                return (
                  <div
                    key={t.id}
                    onClick={() => {
                      useWorkspace.getState().setSymbol(t.symbol)
                      useWorkspace.getState().focusChart(new Date(t.openedAt).getTime())
                      onOpen?.()
                    }}
                    title="Show on chart"
                    className={cn(COLS, 'absolute inset-x-0 cursor-pointer border-b border-border/50 px-4 text-[12px] hover:bg-surface-2/60')}
                    style={{ top: v.start, height: v.size }}
                  >
                    <span className="tabular text-[11px] text-muted">{timeFmt.format(closedMs(t))}</span>
                    <SymbolCell symbol={t.symbol} side={t.side} leverage={t.leverage} mode={t.marginMode} />
                    <span className="tabular text-right font-mono">{formatQty(t.quantity)}</span>
                    <span className="tabular text-right font-mono">{formatPrice(t.entryPrice, precision)}</span>
                    <span className="tabular text-right font-mono">{formatPrice(t.exitPrice, precision)}</span>
                    <span className="tabular text-right font-mono text-muted">{formatMoney(t.fees)}</span>
                    <span className={cn('tabular text-right font-mono', tone(t.netPnl))}>
                      {formatMoney(t.netPnl, true)}
                      <span className="block text-[10px] opacity-75">{formatPercent(roe(t))} ROE</span>
                    </span>
                    <span>
                      <span className={cn('rounded-sm px-1.5 py-0.5 text-[10.5px] font-medium', REASON[t.reason]?.cls)}>{REASON[t.reason]?.label ?? t.reason}</span>
                    </span>
                    <span className="tabular text-right text-[11px] text-muted">{formatDuration(holdSeconds(t))}</span>
                    <NoteCell trade={t} />
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function NoteCell({ trade }: { trade: PaperTrade }) {
  const update = useUpdateTrade()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  return (
    <span onClick={(e) => e.stopPropagation()} className="min-w-0">
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o)
          if (o) setText(trade.note)
        }}
      >
        <PopoverTrigger asChild>
          <button className="group flex w-full min-w-0 items-center gap-1.5 text-left text-[11px]" title={trade.note || 'Add a note'}>
            <NotebookPen className={cn('size-3.5 shrink-0', trade.note ? 'text-accent' : 'text-subtle opacity-50 group-hover:opacity-100')} />
            <span className={cn('truncate', trade.note ? 'text-muted' : 'text-subtle opacity-0 group-hover:opacity-100')}>{trade.note || 'Add note'}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 space-y-2" align="end">
          <p className="text-[12px] font-medium">Note · {displaySymbol(trade.symbol)} {trade.side}</p>
          <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Why you took it, what went right or wrong…" maxLength={2000} />
          <Button
            size="sm"
            variant="primary"
            className="w-full"
            disabled={update.isPending}
            onClick={() =>
              update.mutate(
                { id: trade.id, note: text.trim() },
                { onSuccess: () => setOpen(false), onError: (e) => toast.error('Could not save note', { description: e.message }) },
              )
            }
          >
            Save note
          </Button>
        </PopoverContent>
      </Popover>
    </span>
  )
}

function Toggle<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="flex h-7 shrink-0 items-center rounded-md bg-surface-2/60 p-0.5 text-[11px]">
      {options.map(([v, label]) => (
        <button key={v} onClick={() => onChange(v)} className={cn('h-6 rounded-sm px-2 font-medium', value === v ? 'border border-border-strong bg-elevated text-foreground' : 'text-muted hover:text-foreground')}>
          {label}
        </button>
      ))}
    </div>
  )
}

function exportCsv(trades: PaperTrade[]) {
  const head = ['closedAt', 'openedAt', 'symbol', 'side', 'leverage', 'marginMode', 'quantity', 'entryPrice', 'exitPrice', 'margin', 'grossPnl', 'fees', 'netPnl', 'reason', 'note'] as const
  const esc = (v: unknown) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = [head.join(','), ...trades.map((t) => head.map((k) => esc(t[k])).join(','))].join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  a.download = `paper-trades-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
