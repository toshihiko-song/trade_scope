/** Side-panel order ticket: long or short the chart's symbol with leverage, stop loss and take profit. */
import NumberFlow from '@number-flow/react'
import { ArrowDownRight, ArrowUpRight, Crosshair, LayoutDashboard, Loader2, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useMemo, type ReactNode } from 'react'
import { toast } from 'sonner'

import { useQuotes } from '@/features/market/api'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol, formatPrice, pricePrecision, splitSymbol } from '@/shared/lib/format'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Input, Switch } from '@/shared/ui/input'
import { Tooltip } from '@/shared/ui/overlays'

import { formatMoney, formatPercent, formatQty, tone } from '@/features/backtest/format'

import { type LivePosition, useClosePosition, useLivePositions, usePlaceOrder } from './api'
import { BracketEditor } from './BracketEditor'
import { crossLiquidationPrice, LEVERAGE_STEPS, leverageStep, maintenanceRate, MAX_LEVERAGE, marginForBudget, pnlAt, previewOrder, roundQty } from './calc'
import { useJournal } from './journalStore'
import { useTicket } from './ticketStore'
import type { OrderType } from './types'

const LEVERAGE_PRESETS = [1, 5, 10, 25, 50, 100, 200, 500]
const num = (s: string) => (s.trim() === '' ? NaN : Number(s))

export function OrderTicket() {
  const symbol = useWorkspace((s) => s.symbol)
  const t = useTicket()
  const { account, equity, unrealized, positions, cross } = useLivePositions()
  const last = useQuotes([symbol])[symbol]?.last ?? null
  const precision = useMemo(() => pricePrecision(symbol, last ? [last] : []), [symbol, last])
  const place = usePlaceOrder()
  const quote = splitSymbol(symbol).quote ?? (symbol.startsWith('PSE:') ? 'PHP' : 'USD')
  const base = splitSymbol(symbol).base

  const isMarket = t.orderType === 'market'
  const entry = isMarket ? (last ?? NaN) : num(t.price)
  const feeRate = account?.feeRate ?? 0
  const preview = previewOrder({ side: t.side, price: entry, leverage: t.leverage, feeRate, size: num(t.size), sizeMode: t.sizeMode })
  const qty = preview ? roundQty(preview.quantity) : 0
  const isCross = t.marginMode === 'cross'
  // Cross: liquidation depends on the whole cross account, including this new position.
  const liquidation = !preview
    ? null
    : isCross
      ? crossLiquidationPrice(t.side, entry, qty, cross.pool - preview.fee + cross.pnl - cross.maintenance - qty * entry * maintenanceRate(t.leverage))
      : preview.liquidation
  const liqMove = liquidation !== null && entry > 0 ? Math.abs(liquidation / entry - 1) * 100 : null
  const available = account?.available ?? 0
  const tooBig = preview !== null && preview.cost > available + 1e-9
  const long = t.side === 'buy'
  const sl = t.slOn ? num(t.stopLoss) : NaN
  const tp = t.tpOn ? num(t.takeProfit) : NaN
  const slBad = t.slOn && Number.isFinite(sl) && Number.isFinite(entry) && (long ? sl >= entry : sl <= entry)
  const tpBad = t.tpOn && Number.isFinite(tp) && Number.isFinite(entry) && (long ? tp <= entry : tp >= entry)

  const setPct = (pct: number) => {
    const margin = marginForBudget(Math.max(0, available) * pct, t.leverage, feeRate)
    if (t.sizeMode === 'margin') t.set({ size: String(Math.floor(margin * 100) / 100) })
    else if (entry > 0) t.set({ size: String(roundQty((margin * t.leverage) / entry)) })
  }

  const setType = (orderType: OrderType) => {
    t.set({ orderType, price: orderType !== 'market' && !t.price && last ? last.toFixed(precision) : t.price })
  }

  /** Fill a stop or target a given % away from the entry (on the losing or winning side). */
  const bracketAt = (which: 'stopLoss' | 'takeProfit', pct: number) => {
    if (!(entry > 0)) return
    const sign = (which === 'stopLoss' ? -1 : 1) * (long ? 1 : -1)
    t.set({ [which]: (entry * (1 + (sign * pct) / 100)).toFixed(precision) })
  }

  const submit = () => {
    if (!preview || qty <= 0) return toast.error('Enter a size')
    place.mutate(
      {
        symbol,
        side: t.side,
        orderType: t.orderType,
        quantity: qty,
        price: isMarket ? null : entry,
        leverage: t.leverage,
        marginMode: t.marginMode,
        stopLoss: t.slOn && Number.isFinite(sl) ? sl : null,
        takeProfit: t.tpOn && Number.isFinite(tp) ? tp : null,
      },
      {
        onSuccess: (o) =>
          toast.success(o.status === 'filled' ? `${long ? 'Long' : 'Short'} opened` : 'Order placed', {
            description: `${formatQty(o.quantity)} ${displaySymbol(symbol)} @ ${formatPrice(o.fillPrice ?? o.price, precision)} · ${o.leverage}× ${o.marginMode}`,
          }),
        onError: (e) => toast.error('Order rejected', { description: e.message }),
      },
    )
  }

  const here = positions.filter((p) => p.symbol === symbol)

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2 sm:px-4 sm:pt-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-[13.5px] font-semibold">
            <span className="hidden md:inline">Trade</span>
            <span className="rounded-sm border border-up/25 bg-up/10 px-1.5 py-px text-[10.5px] font-medium text-up">Paper</span>
          </h2>
          <p className="text-[11px] text-subtle">
            {displaySymbol(symbol)} · <span className="tabular font-mono">{formatPrice(last, precision)}</span>
          </p>
        </div>
        <Tooltip content="Stats, win rate and trade history">
          <Button size="sm" variant="ghost" onClick={() => useJournal.getState().setOpen(true)}>
            <LayoutDashboard /> Dashboard
          </Button>
        </Tooltip>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-6 sm:px-4 sm:pb-4">
        {/* Account */}
        <div className="grid grid-cols-3 gap-1.5">
          <Stat label="Equity">{equity === null ? '—' : <NumberFlow value={equity} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} />}</Stat>
          <Stat label="Available">{account ? formatMoney(account.available) : '—'}</Stat>
          <Stat label="Unrealized" className={tone(unrealized)}>
            {formatMoney(unrealized, true)}
          </Stat>
        </div>

        {/* Side */}
        <div className="grid grid-cols-2 gap-1 rounded-md bg-surface-2/60 p-1">
          {(['buy', 'sell'] as const).map((side) => (
            <button
              key={side}
              onClick={() => t.set({ side })}
              className={cn(
                'relative flex h-9 items-center justify-center gap-1.5 rounded-md text-[13px] font-semibold transition-colors',
                t.side === side ? (side === 'buy' ? 'text-up' : 'text-down') : 'text-muted hover:text-foreground',
              )}
            >
              {t.side === side && (
                <motion.span
                  layoutId="ticket-side"
                  className={cn('absolute inset-0 rounded-md ring-1', side === 'buy' ? 'bg-up/12 ring-up/30' : 'bg-down/12 ring-down/30')}
                  transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                />
              )}
              <span className="relative flex items-center gap-1.5">
                {side === 'buy' ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}
                {side === 'buy' ? 'Buy / Long' : 'Sell / Short'}
              </span>
            </button>
          ))}
        </div>

        {/* Type & price */}
        <div className="space-y-2">
          <Segmented value={t.orderType} onChange={setType} options={[['market', 'Market'], ['limit', 'Limit'], ['stop', 'Stop']]} />
          {!isMarket && (
            <Labeled
              label={t.orderType === 'limit' ? 'Limit price' : 'Stop trigger'}
              hint={
                t.orderType === 'limit'
                  ? `Fills when the price is ${long ? 'at or below' : 'at or above'} this`
                  : `Enters at market when the price ${long ? 'rises to' : 'falls to'} this`
              }
              suffix={
                <button className="text-[11px] font-medium text-accent underline-offset-2 hover:underline" onClick={() => last && t.set({ price: last.toFixed(precision) })}>
                  Last
                </button>
              }
            >
              <Input type="number" step="any" value={t.price} onChange={(e) => t.set({ price: e.target.value })} className="tabular font-mono" />
            </Labeled>
          )}
        </div>

        {/* Margin mode & leverage */}
        <div className="space-y-2">
          <Segmented
            value={t.marginMode}
            onChange={(marginMode) => t.set({ marginMode })}
            options={[
              ['isolated', 'Isolated'],
              ['cross', 'Cross'],
            ]}
          />
          <p className="text-[11px] text-subtle">
            {isCross
              ? 'Cross: your free balance backs all cross positions together. Losses can exceed this margin; all cross positions liquidate together.'
              : 'Isolated: this position can only lose the margin you put up for it.'}
          </p>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[12px] font-medium text-muted">Leverage</span>
            <span className="flex items-center gap-0.5">
              <input
                type="number"
                min={1}
                max={MAX_LEVERAGE}
                value={t.leverage}
                onChange={(e) => {
                  const v = Math.round(Number(e.target.value))
                  if (v >= 1 && v <= MAX_LEVERAGE) t.set({ leverage: v })
                }}
                className={cn(
                  'tabular w-14 rounded border border-transparent bg-transparent text-right font-mono text-[13px] font-semibold outline-none hover:border-border focus:border-accent/60',
                  t.leverage >= 100 && 'text-warn',
                )}
                aria-label="Leverage"
              />
              <span className="font-mono text-[13px] font-semibold">×</span>
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={LEVERAGE_STEPS.length - 1}
            value={leverageStep(t.leverage)}
            onChange={(e) => t.set({ leverage: LEVERAGE_STEPS[Number(e.target.value)] })}
            className="w-full accent-[var(--accent)]"
            aria-label="Leverage slider"
          />
          <div className="grid grid-cols-4 gap-1 sm:grid-cols-8">
            {LEVERAGE_PRESETS.map((l) => (
              <button
                key={l}
                onClick={() => t.set({ leverage: l })}
                data-dense
                className={cn(
                  'h-7 rounded-sm text-[11px] font-medium transition-colors duration-150',
                  t.leverage === l ? 'border border-accent/40 bg-accent/10 text-accent' : 'bg-surface-2/60 text-muted hover:text-foreground',
                )}
              >
                {l}×
              </button>
            ))}
          </div>
          {t.leverage >= 50 && (
            <p className="text-[11px] text-warn">
              At {t.leverage}× a {((1 / t.leverage - maintenanceRate(t.leverage)) * 100).toFixed(2)}% move against an isolated position liquidates it.
            </p>
          )}
        </div>

        {/* Size */}
        <div className="space-y-2">
          <Labeled
            label={t.sizeMode === 'margin' ? `Margin (${quote})` : `Quantity (${base})`}
            suffix={
              <button
                className="text-[11px] font-medium text-accent underline-offset-2 hover:underline"
                onClick={() => {
                  const size = preview ? (t.sizeMode === 'margin' ? String(roundQty(preview.quantity)) : String(Math.round(preview.margin * 100) / 100)) : ''
                  t.set({ sizeMode: t.sizeMode === 'margin' ? 'qty' : 'margin', size })
                }}
              >
                Use {t.sizeMode === 'margin' ? base : quote}
              </button>
            }
          >
            <Input type="number" step="any" min={0} value={t.size} onChange={(e) => t.set({ size: e.target.value })} className="tabular font-mono" placeholder="0" />
          </Labeled>
          <div className="flex gap-1">
            {[0.1, 0.25, 0.5, 1].map((p) => (
              <button
                key={p}
                onClick={() => setPct(p)}
                data-dense
                className="h-7 flex-1 rounded-sm bg-surface-2/60 text-[11px] font-medium text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-foreground"
              >
                {p * 100}%
              </button>
            ))}
          </div>
        </div>

        {/* Brackets */}
        <div className="space-y-2.5 rounded-md border border-border p-3">
          <Bracket
            label="Stop loss"
            on={t.slOn}
            onToggle={(slOn) => {
              t.set({ slOn })
              if (slOn && !t.stopLoss) bracketAt('stopLoss', 2)
            }}
            value={t.stopLoss}
            onValue={(stopLoss) => t.set({ stopLoss })}
            bad={slBad ? `Must be ${long ? 'below' : 'above'} the entry` : null}
            estimate={t.slOn && preview && Number.isFinite(sl) ? pnlAt(t.side, entry, sl, qty) : null}
            pct={Number.isFinite(sl) && entry > 0 ? ((sl - entry) / entry) * 100 : null}
            presets={[1, 2, 5]}
            onPreset={(p) => bracketAt('stopLoss', p)}
          />
          <Bracket
            label="Take profit"
            on={t.tpOn}
            onToggle={(tpOn) => {
              t.set({ tpOn })
              if (tpOn && !t.takeProfit) bracketAt('takeProfit', 4)
            }}
            value={t.takeProfit}
            onValue={(takeProfit) => t.set({ takeProfit })}
            bad={tpBad ? `Must be ${long ? 'above' : 'below'} the entry` : null}
            estimate={t.tpOn && preview && Number.isFinite(tp) ? pnlAt(t.side, entry, tp, qty) : null}
            pct={Number.isFinite(tp) && entry > 0 ? ((tp - entry) / entry) * 100 : null}
            presets={[2, 4, 10]}
            onPreset={(p) => bracketAt('takeProfit', p)}
          />
        </div>

        {/* Summary */}
        <dl className="space-y-1 text-[12px]">
          <Row label="Quantity">{preview ? `${formatQty(qty)} ${base}` : '—'}</Row>
          <Row label="Position value">{preview ? formatMoney(preview.notional) : '—'}</Row>
          <Row label="Margin">{preview ? formatMoney(preview.margin) : '—'}</Row>
          <Row label={`Fee (${(feeRate * 100).toFixed(3)}%)`}>{preview ? formatMoney(preview.fee) : '—'}</Row>
          <Row label={isCross ? 'Est. liquidation (cross)' : 'Est. liquidation'}>
            <span className="text-warn">
              {preview ? (liquidation === null ? 'none' : formatPrice(liquidation, precision)) : '—'}
              {liqMove !== null && <span className="ml-1 text-[10px] opacity-75">({liqMove.toFixed(2)}% away)</span>}
            </span>
          </Row>
        </dl>
        {tooBig && <p className="text-[11px] text-down">Not enough available balance: this needs {formatMoney(preview!.cost)}.</p>}

        <Button
          className={cn('h-11 w-full text-[13.5px] font-semibold text-white', long ? 'bg-up hover:brightness-110' : 'bg-down hover:brightness-110')}
          disabled={!preview || qty <= 0 || tooBig || slBad || tpBad || place.isPending}
          onClick={submit}
        >
          {place.isPending ? <Loader2 className="animate-spin" /> : null}
          {long ? 'Buy / Long' : 'Sell / Short'} {qty > 0 ? `${formatQty(qty)} ${base}` : ''}
        </Button>

        {here.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-subtle">Open on {displaySymbol(symbol)}</p>
            {here.map((p) => (
              <MiniPosition key={p.id} p={p} precision={precision} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function MiniPosition({ p, precision }: { p: LivePosition; precision: number }) {
  const close = useClosePosition()
  return (
    <div className="flex items-center gap-2 rounded-md border border-border bg-surface-2/40 px-2.5 py-2 text-[12px]">
      <span className={cn('rounded-sm px-1.5 py-0.5 text-[10.5px] font-semibold capitalize', p.side === 'long' ? 'bg-up/12 text-up' : 'bg-down/12 text-down')}>
        {p.side} {p.leverage}×{p.marginMode === 'cross' ? ' · cross' : ''}
      </span>
      <span className="tabular min-w-0 flex-1 truncate font-mono text-muted">
        {formatQty(p.quantity)} @ {formatPrice(p.entryPrice, precision)}
        <span className="block text-[10px]">
          <span className={p.stopLoss === null ? 'text-subtle' : 'text-down'}>SL {p.stopLoss === null ? '—' : formatPrice(p.stopLoss, precision)}</span>
          {' · '}
          <span className={p.takeProfit === null ? 'text-subtle' : 'text-up'}>TP {p.takeProfit === null ? '—' : formatPrice(p.takeProfit, precision)}</span>
        </span>
      </span>
      <span className={cn('tabular font-mono', tone(p.pnl))}>
        {formatMoney(p.pnl, true)}
        <span className="ml-1 text-[10px] opacity-75">{formatPercent(p.roe)}</span>
      </span>
      <BracketEditor position={p} align="end">
        <button className="rounded p-1 text-muted hover:bg-surface-2 hover:text-foreground" aria-label="Edit stop loss and take profit" title="Edit stop loss and take profit">
          <Crosshair className="size-3.5" />
        </button>
      </BracketEditor>
      <Tooltip content="Close at market">
        <button
          onClick={() => close.mutate({ id: p.id }, { onError: (e) => toast.error('Close failed', { description: e.message }) })}
          className="rounded p-1 text-muted hover:bg-down/10 hover:text-down"
          aria-label="Close position"
        >
          <X className="size-3.5" />
        </button>
      </Tooltip>
    </div>
  )
}

function Stat({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className="min-w-0 rounded-sm border border-border bg-surface-2/50 px-2.5 py-1.5">
      <p className="truncate text-[11px] font-medium text-subtle">{label}</p>
      <p className={cn('tabular truncate font-mono text-[12px] font-semibold', className)}>{children}</p>
    </div>
  )
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="grid grid-flow-col gap-1 rounded-md bg-surface-2/60 p-1">
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={cn('h-7 rounded-sm text-[12px] font-medium transition-colors duration-150', value === v ? 'border border-border-strong bg-elevated text-foreground' : 'text-muted hover:text-foreground')}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function Labeled({ label, hint, suffix, children }: { label: string; hint?: string; suffix?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-medium text-muted">{label}</span>
        {suffix}
      </div>
      {children}
      {hint && <p className="text-[11px] text-subtle">{hint}</p>}
    </div>
  )
}

function Bracket(props: {
  label: string
  on: boolean
  onToggle: (on: boolean) => void
  value: string
  onValue: (v: string) => void
  bad: string | null
  estimate: number | null
  pct: number | null
  presets: number[]
  onPreset: (pct: number) => void
}) {
  return (
    <div className="space-y-1.5">
      <label className="flex items-center justify-between">
        <span className="text-[12px] font-medium text-muted">{props.label}</span>
        <Switch checked={props.on} onCheckedChange={props.onToggle} aria-label={props.label} />
      </label>
      {props.on && (
        <>
          <div className="flex gap-1.5">
            <Input type="number" step="any" value={props.value} onChange={(e) => props.onValue(e.target.value)} className={cn('tabular h-8 font-mono', props.bad && 'border-down/60')} />
            {props.presets.map((p) => (
              <button
                key={p}
                onClick={() => props.onPreset(p)}
                data-dense
                className="h-9 shrink-0 rounded-sm bg-surface-2/60 px-2.5 text-[11px] font-medium text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-foreground"
              >
                {p}%
              </button>
            ))}
          </div>
          <p className={cn('tabular text-[11px]', props.bad ? 'text-down' : 'text-subtle')}>
            {props.bad ?? (props.estimate === null ? ' ' : `${formatPercent(props.pct)} from entry · est. ${formatMoney(props.estimate, true)} before fees`)}
          </p>
        </>
      )}
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular font-mono">{children}</dd>
    </div>
  )
}
