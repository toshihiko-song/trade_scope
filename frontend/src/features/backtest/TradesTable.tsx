/** Every trade of the backtest; click a row to see it on the chart. */
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDownUp } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import { useWorkspace } from '@/features/workspace/store'
import { formatPrice } from '@/shared/lib/format'
import type { StrategyTrade } from '@/shared/lib/types'
import { cn } from '@/shared/lib/utils'

import { formatMoney, formatPercent, formatQty, tone } from './format'

const timeFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const COLS = 'grid grid-cols-[44px_68px_minmax(150px,1.3fr)_minmax(150px,1.3fr)_minmax(70px,0.6fr)_minmax(110px,0.9fr)_minmax(90px,0.7fr)_minmax(90px,0.7fr)_minmax(100px,0.8fr)] items-center gap-x-3'

interface Props {
  trades: StrategyTrade[]
  precision: number
}

export function TradesTable({ trades, precision }: Props) {
  const [newestFirst, setNewestFirst] = useState(true)
  const focusChart = useWorkspace((s) => s.focusChart)
  const rows = useMemo(() => {
    let cum = 0
    const withCum = trades.map((t) => ({ t, cum: t.open ? null : (cum += t.pnl) }))
    return newestFirst ? withCum.reverse() : withCum
  }, [trades, newestFirst])
  const scrollRef = useRef<HTMLDivElement>(null)
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scrollRef.current, estimateSize: () => 44, overscan: 12 })

  if (!trades.length) {
    return <p className="p-6 text-center text-sm text-muted">No trades in this range. Try a longer range or different inputs.</p>
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn(COLS, 'shrink-0 border-b border-border px-4 py-2 text-[10px] font-semibold tracking-wider text-subtle uppercase')}>
        <button className="flex items-center gap-1 hover:text-foreground" onClick={() => setNewestFirst((v) => !v)} aria-label="Reverse order">
          # <ArrowDownUp className="size-3" />
        </button>
        <span>Type</span>
        <span>Entry</span>
        <span>Exit</span>
        <span className="text-right">Qty</span>
        <span className="text-right">P&amp;L</span>
        <span className="text-right">Run-up</span>
        <span className="text-right">Drawdown</span>
        <span className="text-right">Cum. P&amp;L</span>
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto" data-testid="trades-table">
        <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
          {virtual.getVirtualItems().map((v) => {
            const { t, cum } = rows[v.index]
            const long = t.direction === 'long'
            return (
              <button
                key={t.number}
                onClick={() => focusChart(t.entryTime)}
                title="Show on chart"
                className={cn(COLS, 'absolute inset-x-0 border-b border-border/50 px-4 text-left text-[12px] transition-colors hover:bg-surface-2/70')}
                style={{ top: v.start, height: v.size }}
              >
                <span className="tabular font-mono text-subtle">{t.number}</span>
                <span>
                  <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase', long ? 'bg-up/12 text-up' : 'bg-down/12 text-down')}>
                    {long ? 'Long' : 'Short'}
                  </span>
                </span>
                <Cell time={t.entryTime} price={t.entryPrice} label={t.entryComment ?? t.entryId} precision={precision} />
                {t.open ? (
                  <span className="text-[11px] font-medium text-warn">Open</span>
                ) : (
                  <Cell time={t.exitTime!} price={t.exitPrice!} label={t.exitComment ?? t.exitId ?? ''} precision={precision} />
                )}
                <span className="tabular text-right font-mono text-muted">{formatQty(t.qty)}</span>
                <span className={cn('tabular text-right font-mono', tone(t.pnl))}>
                  {formatMoney(t.pnl, true)}
                  <span className="block text-[10px] opacity-75">{formatPercent(t.pnlPercent)}</span>
                </span>
                <span className="tabular text-right font-mono text-muted">{formatMoney(t.runup)}</span>
                <span className="tabular text-right font-mono text-muted">{formatMoney(t.drawdown)}</span>
                <span className={cn('tabular text-right font-mono', tone(cum))}>{cum === null ? '—' : formatMoney(cum, true)}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function Cell({ time, price, label, precision }: { time: number; price: number; label: string; precision: number }) {
  return (
    <span className="min-w-0">
      <span className="flex items-baseline gap-2">
        <span className="tabular font-mono">{formatPrice(price, precision)}</span>
        <span className="truncate text-[10px] text-subtle">{label}</span>
      </span>
      <span className="block text-[10px] text-muted">{timeFmt.format(time)}</span>
    </span>
  )
}
