/** Open positions (live P&L, editable stop and target, close) and pending orders. */
import { Pencil, X } from 'lucide-react'
import { toast } from 'sonner'

import { formatMoney, formatPercent, formatQty, tone } from '@/features/backtest/format'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol, formatPrice, pricePrecision } from '@/shared/lib/format'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Tooltip } from '@/shared/ui/overlays'

import { type LivePosition, useCancelOrder, useClosePosition } from './api'
import { BracketEditor } from './BracketEditor'
import { roundQty } from './calc'
import type { MarginMode, PaperOrder } from './types'

const POS_COLS =
  'grid grid-cols-[minmax(130px,1.2fr)_minmax(90px,0.8fr)_minmax(90px,0.8fr)_minmax(90px,0.8fr)_minmax(90px,0.8fr)_minmax(80px,0.7fr)_minmax(120px,1fr)_minmax(130px,1fr)_150px] items-center gap-x-3'

const prec = (symbol: string, ...values: (number | null)[]) => pricePrecision(symbol, values.filter((v): v is number => v !== null))

export function PositionsTable({ positions }: { positions: LivePosition[] }) {
  if (!positions.length) return <Empty>No open positions. Open one from the Trade panel or right-click the chart.</Empty>
  return (
    <div className="h-full min-h-0 overflow-auto">
      <div className="min-w-[1050px]">
        <div className={cn(POS_COLS, 'sticky top-0 z-10 border-b border-border bg-surface px-4 py-2 text-[11px] font-medium text-subtle')}>
          <span>Symbol</span>
          <span className="text-right">Size</span>
          <span className="text-right">Entry</span>
          <span className="text-right">Mark</span>
          <span className="text-right">Liq. price</span>
          <span className="text-right">Margin</span>
          <span className="text-right">Unrealized P&amp;L</span>
          <span>Stop / Target</span>
          <span />
        </div>
        {positions.map((p) => (
          <PositionRow key={p.id} p={p} />
        ))}
      </div>
    </div>
  )
}

function PositionRow({ p }: { p: LivePosition }) {
  const close = useClosePosition()
  const precision = prec(p.symbol, p.entryPrice, p.mark)
  const doClose = (quantity?: number) =>
    close.mutate(
      { id: p.id, quantity },
      {
        onSuccess: (t) => toast.success(quantity ? 'Partly closed' : 'Position closed', { description: `${displaySymbol(p.symbol)} · P&L ${formatMoney(t.netPnl, true)}` }),
        onError: (e) => toast.error('Close failed', { description: e.message }),
      },
    )
  const nearLiq = p.mark !== null && p.liq !== null && Math.abs(p.mark - p.liq) / p.mark < 0.02
  return (
    <div className={cn(POS_COLS, 'border-b border-border/50 px-4 py-2 text-[12px] transition-colors hover:bg-surface-2/50')}>
      <SymbolCell symbol={p.symbol} side={p.side} leverage={p.leverage} mode={p.marginMode} />
      <span className="tabular text-right font-mono">
        {formatQty(p.quantity)}
        <span className="block text-[10px] text-muted">{formatMoney(p.quantity * (p.mark ?? p.entryPrice))}</span>
      </span>
      <span className="tabular text-right font-mono">{formatPrice(p.entryPrice, precision)}</span>
      <span className="tabular text-right font-mono">{formatPrice(p.mark, precision)}</span>
      <span className={cn('tabular text-right font-mono', nearLiq ? 'font-semibold text-down' : 'text-warn')}>{p.liq === null ? '—' : `${p.marginMode === 'cross' ? '≈ ' : ''}${formatPrice(p.liq, precision)}`}</span>
      <span className="tabular text-right font-mono text-muted">{formatMoney(p.margin)}</span>
      <span className={cn('tabular text-right font-mono', tone(p.pnl))}>
        {formatMoney(p.pnl, true)}
        <span className="block text-[10px] opacity-75">{formatPercent(p.roe)} ROE</span>
      </span>
      <BracketEditor position={p}>
        <button
          className="step group flex min-w-0 items-center gap-2 rounded-sm border border-border px-1.5 py-1 text-left text-[11px] hover:border-border-strong hover:bg-surface-2"
          title="Edit stop loss and take profit"
        >
          <span className="tabular min-w-0 font-mono">
            <span className={cn('block truncate', p.stopLoss === null ? 'text-subtle' : 'text-down')}>SL {p.stopLoss === null ? '—' : formatPrice(p.stopLoss, precision)}</span>
            <span className={cn('block truncate', p.takeProfit === null ? 'text-subtle' : 'text-up')}>TP {p.takeProfit === null ? '—' : formatPrice(p.takeProfit, precision)}</span>
          </span>
          <Pencil className="size-3 shrink-0 text-muted group-hover:text-foreground" />
        </button>
      </BracketEditor>
      <span className="flex justify-end gap-1">
        <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" disabled={close.isPending} onClick={() => doClose(roundQty(p.quantity / 2))}>
          50%
        </Button>
        <Button size="sm" variant="danger" className="h-7 px-2.5 text-[11px]" disabled={close.isPending} onClick={() => doClose()}>
          Close
        </Button>
      </span>
    </div>
  )
}

const ORD_COLS =
  'grid grid-cols-[110px_minmax(130px,1.2fr)_70px_minmax(90px,0.8fr)_minmax(80px,0.7fr)_minmax(90px,0.8fr)_minmax(130px,1fr)_90px] items-center gap-x-3'
const timeFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })

export function OrdersTable({ orders }: { orders: PaperOrder[] }) {
  const cancel = useCancelOrder()
  if (!orders.length) return <Empty>No pending orders. Limit and stop orders wait here until the price reaches them.</Empty>
  return (
    <div className="h-full min-h-0 overflow-auto">
      <div className="min-w-[900px]">
        <div className={cn(ORD_COLS, 'sticky top-0 z-10 border-b border-border bg-surface px-4 py-2 text-[11px] font-medium text-subtle')}>
          <span>Placed</span>
          <span>Symbol</span>
          <span>Type</span>
          <span className="text-right">Price</span>
          <span className="text-right">Qty</span>
          <span className="text-right">Value</span>
          <span>Stop / Target</span>
          <span />
        </div>
        {orders.map((o) => {
          const precision = prec(o.symbol, o.price)
          return (
            <div key={o.id} className={cn(ORD_COLS, 'border-b border-border/50 px-4 py-2 text-[12px] hover:bg-surface-2/50')}>
              <span className="tabular text-[11px] text-muted">{timeFmt.format(new Date(o.createdAt))}</span>
              <SymbolCell symbol={o.symbol} side={o.side === 'buy' ? 'long' : 'short'} leverage={o.leverage} mode={o.marginMode} />
              <span className="text-[11px] font-medium capitalize">{o.orderType}</span>
              <span className="tabular text-right font-mono">{formatPrice(o.price, precision)}</span>
              <span className="tabular text-right font-mono">{formatQty(o.quantity)}</span>
              <span className="tabular text-right font-mono text-muted">{formatMoney(o.quantity * (o.price ?? 0))}</span>
              <span className="tabular font-mono text-[11px]">
                <span className={cn('block', o.stopLoss === null ? 'text-subtle' : 'text-down')}>SL {o.stopLoss === null ? '—' : formatPrice(o.stopLoss, precision)}</span>
                <span className={cn('block', o.takeProfit === null ? 'text-subtle' : 'text-up')}>TP {o.takeProfit === null ? '—' : formatPrice(o.takeProfit, precision)}</span>
              </span>
              <span className="flex justify-end">
                <Tooltip content="Cancel order">
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => cancel.mutate(o.id, { onError: (e) => toast.error('Cancel failed', { description: e.message }) })}>
                    <X className="size-3.5" /> Cancel
                  </Button>
                </Tooltip>
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function SymbolCell({ symbol, side, leverage, mode }: { symbol: string; side: 'long' | 'short'; leverage: number; mode?: MarginMode }) {
  const setSymbol = useWorkspace((s) => s.setSymbol)
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className={cn('h-7 w-0.5 shrink-0 rounded-full', side === 'long' ? 'bg-up' : 'bg-down')} />
      <span className="min-w-0">
        <button onClick={() => setSymbol(symbol)} data-dense className="block truncate font-medium transition-colors hover:text-accent" title="Open chart">
          {displaySymbol(symbol)}
        </button>
        <span className={cn('text-[10.5px] font-semibold capitalize', side === 'long' ? 'text-up' : 'text-down')}>
          {side} {leverage}×
        </span>
        {mode && <span className="ml-1.5 rounded-sm border border-border bg-surface-2 px-1 py-px text-[10px] font-medium text-muted">{mode === 'cross' ? 'Cross' : 'Iso'}</span>}
      </span>
    </span>
  )
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="p-8 text-center text-[12.5px] text-muted">{children}</p>
}
