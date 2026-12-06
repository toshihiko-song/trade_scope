/** Edit a position's stop loss and take profit: price inputs, % presets and the P&L at each level. */
import { X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { formatMoney, formatPercent, tone } from '@/features/backtest/format'
import { displaySymbol, formatPrice, pricePrecision } from '@/shared/lib/format'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/overlays'

import { type LivePosition, useUpdatePosition } from './api'
import { bracketError, defaultBracket, pnlAt } from './calc'

type Which = 'stopLoss' | 'takeProfit'

export function BracketEditor({ position: p, children, align = 'start' }: { position: LivePosition; children: ReactNode; align?: 'start' | 'end' }) {
  const update = useUpdatePosition()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<Which, string>>({ stopLoss: '', takeProfit: '' })
  const precision = pricePrecision(p.symbol, [p.entryPrice, ...(p.mark ? [p.mark] : [])])
  const reference = p.mark ?? p.entryPrice

  const parsed = (w: Which) => (values[w].trim() === '' ? null : Number(values[w]))
  const errors = {
    stopLoss: bracketError(p.side, 'stopLoss', parsed('stopLoss'), reference),
    takeProfit: bracketError(p.side, 'takeProfit', parsed('takeProfit'), reference),
  }

  const save = () =>
    update.mutate(
      { id: p.id, stopLoss: parsed('stopLoss'), takeProfit: parsed('takeProfit') },
      {
        onSuccess: () => {
          toast.success('Stop and target updated', { description: displaySymbol(p.symbol) })
          setOpen(false)
        },
        onError: (e) => toast.error('Could not update', { description: e.message }),
      },
    )

  const row = (w: Which, label: string, presets: number[]) => {
    const v = parsed(w)
    const pnl = v !== null && Number.isFinite(v) ? pnlAt(p.side, p.entryPrice, v, p.quantity) : null
    const pct = v !== null && Number.isFinite(v) ? ((v - p.entryPrice) / p.entryPrice) * 100 : null
    const sign = (w === 'stopLoss' ? -1 : 1) * (p.side === 'long' ? 1 : -1)
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className={cn('text-[11px] font-medium', w === 'stopLoss' ? 'text-down' : 'text-up')}>{label}</span>
          {values[w] !== '' && (
            <button onClick={() => setValues((s) => ({ ...s, [w]: '' }))} className="flex items-center gap-0.5 text-[10px] text-muted hover:text-down">
              <X className="size-3" /> Remove
            </button>
          )}
        </div>
        <div className="flex gap-1">
          <Input
            type="number"
            step="any"
            placeholder="None"
            value={values[w]}
            onChange={(e) => setValues((s) => ({ ...s, [w]: e.target.value }))}
            className={cn('tabular h-8 font-mono', errors[w] && 'border-down/60')}
          />
          {presets.map((pc) => (
            <button
              key={pc}
              title={`${pc}% from entry`}
              onClick={() => setValues((s) => ({ ...s, [w]: (p.entryPrice * (1 + (sign * pc) / 100)).toFixed(precision) }))}
              data-dense
              className="h-9 shrink-0 rounded-sm bg-surface-2/60 px-2 text-[11px] font-medium text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-foreground"
            >
              {pc}%
            </button>
          ))}
        </div>
        <p className={cn('tabular text-[10px]', errors[w] ? 'text-down' : 'text-subtle')}>
          {errors[w] ?? (pnl === null ? 'Not set' : <>{formatPercent(pct)} from entry · <span className={tone(pnl)}>{formatMoney(pnl, true)}</span> before fees</>)}
        </p>
      </div>
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) {
          setValues({
            stopLoss: p.stopLoss === null ? '' : String(p.stopLoss),
            takeProfit: p.takeProfit === null ? '' : String(p.takeProfit),
          })
        }
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-[min(18rem,calc(100vw-1.5rem))] space-y-3" align={align} onClick={(e) => e.stopPropagation()}>
        <div className="text-[12px]">
          <p className="font-medium">
            {displaySymbol(p.symbol)} <span className={p.side === 'long' ? 'text-up' : 'text-down'}>{p.side} {p.leverage}× {p.marginMode}</span>
          </p>
          <p className="tabular text-[11px] text-muted">
            Entry {formatPrice(p.entryPrice, precision)} · Mark {formatPrice(p.mark, precision)} · Liq <span className="text-warn">{p.liq === null ? '—' : formatPrice(p.liq, precision)}</span>
          </p>
        </div>
        {row('stopLoss', 'Stop loss', [1, 2, 5])}
        {row('takeProfit', 'Take profit', [2, 4, 10])}
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="ghost"
            className="flex-1"
            onClick={() =>
              setValues({
                stopLoss: values.stopLoss || defaultBracket(p.side, 'stopLoss', p.entryPrice, reference).toFixed(precision),
                takeProfit: values.takeProfit || defaultBracket(p.side, 'takeProfit', p.entryPrice, reference).toFixed(precision),
              })
            }
          >
            Suggest
          </Button>
          <Button size="sm" variant="primary" className="flex-1" disabled={update.isPending || Boolean(errors.stopLoss || errors.takeProfit)} onClick={save}>
            Save
          </Button>
        </div>
        <p className="text-[10px] text-subtle">Tip: drag the SL and TP lines on the chart to move them.</p>
      </PopoverContent>
    </Popover>
  )
}
