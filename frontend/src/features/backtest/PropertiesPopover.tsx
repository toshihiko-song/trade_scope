/** Strategy properties (capital, sizing, costs). Blank fields fall back to the script's strategy() values. */
import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'

import type { StrategySettings } from '@/shared/lib/types'
import { Button } from '@/shared/ui/button'
import { Input, Switch } from '@/shared/ui/input'
import { Popover, PopoverContent, PopoverTrigger, Select } from '@/shared/ui/overlays'

import type { Overrides } from './types'

interface Props {
  /** The settings the last run actually used (script values merged with overrides). */
  effective: StrategySettings | null
  overrides: Overrides
  onChange: (o: Overrides) => void
}

const QTY_TYPES = [
  { value: 'percent_of_equity', label: '% of equity' },
  { value: 'cash', label: 'Cash' },
  { value: 'fixed', label: 'Contracts' },
]
const COMMISSION_TYPES = [
  { value: 'percent', label: '%' },
  { value: 'cash_per_order', label: 'per order' },
  { value: 'cash_per_contract', label: 'per contract' },
]

export function PropertiesPopover({ effective, overrides, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Overrides>(overrides)
  const count = Object.keys(overrides).length
  const show = (k: keyof StrategySettings) => (draft[k] ?? effective?.[k]) as never

  const num = (k: 'initialCapital' | 'qtyValue' | 'commissionValue' | 'slippage' | 'pyramiding') => ({
    value: draft[k] ?? '',
    placeholder: effective ? String(effective[k]) : '',
    inputMode: 'decimal' as const,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value.trim()
      setDraft((d) => {
        const next = { ...d }
        if (v === '' || !Number.isFinite(Number(v))) delete next[k]
        else next[k] = Number(v)
        return next
      })
    },
  })

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) setDraft(overrides)
      }}
    >
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" className="gap-1.5">
          <SlidersHorizontal className="size-3.5" />
          Properties
          {count > 0 && <span className="rounded-sm bg-accent/15 px-1 font-mono text-[10.5px] text-accent">{count}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(20rem,calc(100vw-1.5rem))] p-4">
        <p className="mb-3 text-[11px] text-subtle">Blank fields use the values in the script's strategy() call.</p>
        <div className="grid grid-cols-[1fr_1.1fr] items-center gap-x-3 gap-y-2.5 text-[12.5px]">
          <label className="text-muted">Initial capital</label>
          <Input className="h-8" {...num('initialCapital')} aria-label="Initial capital" />

          <label className="text-muted">Order size</label>
          <div className="flex gap-1.5">
            <Input className="h-8 w-20" {...num('qtyValue')} aria-label="Order size" />
            <Select
              className="h-8 flex-1 px-2 text-[12px]"
              value={show('qtyType') ?? 'fixed'}
              onValueChange={(v) => setDraft((d) => ({ ...d, qtyType: v as StrategySettings['qtyType'] }))}
              options={QTY_TYPES}
            />
          </div>

          <label className="text-muted">Commission</label>
          <div className="flex gap-1.5">
            <Input className="h-8 w-20" {...num('commissionValue')} aria-label="Commission" />
            <Select
              className="h-8 flex-1 px-2 text-[12px]"
              value={show('commissionType') ?? 'percent'}
              onValueChange={(v) => setDraft((d) => ({ ...d, commissionType: v as StrategySettings['commissionType'] }))}
              options={COMMISSION_TYPES}
            />
          </div>

          <label className="text-muted">Slippage (ticks)</label>
          <Input className="h-8" {...num('slippage')} aria-label="Slippage" />

          <label className="text-muted">Pyramiding</label>
          <Input className="h-8" {...num('pyramiding')} aria-label="Pyramiding" />

          <label className="text-muted">Fill orders on bar close</label>
          <Switch
            checked={Boolean(show('processOrdersOnClose'))}
            onCheckedChange={(v) => setDraft((d) => ({ ...d, processOrdersOnClose: v }))}
            aria-label="Fill orders on bar close"
          />
        </div>
        <div className="mt-4 flex justify-between">
          <Button size="sm" variant="ghost" onClick={() => setDraft({})} disabled={!Object.keys(draft).length}>
            Use script values
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              onChange(draft)
              setOpen(false)
            }}
          >
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
