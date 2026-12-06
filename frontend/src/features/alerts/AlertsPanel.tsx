import { BellOff, BellRing, CircleAlert, Pause, Play, Plus, Trash2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'

import { useAlerts, useDeleteAlert, useUpdateAlert } from '@/features/alerts/api'
import { useAlertDialog } from '@/features/alerts/dialogStore'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol, timeAgo } from '@/shared/lib/format'
import type { Alert } from '@/shared/lib/types'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Badge, Skeleton } from '@/shared/ui/input'
import { Tooltip } from '@/shared/ui/overlays'

const OP_TEXT: Record<string, string> = {
  crossing: 'crosses',
  crossing_up: 'crosses up',
  crossing_down: 'crosses down',
  greater_than: '>',
  less_than: '<',
  up: 'up',
  down: 'down',
  either: 'moves',
}

function describe(a: Alert) {
  if (a.kind === 'price') return `${OP_TEXT[a.operator]} ${a.value}`
  if (a.kind === 'drawing') return `${OP_TEXT[a.operator]} drawing`
  if (a.kind === 'change') return `${OP_TEXT[a.operator]} ${a.value}% in ${a.bars} bars`
  return `script · ${a.conditionId}`
}

export function AlertsPanel() {
  const { data: alerts, isLoading } = useAlerts()
  const show = useAlertDialog((s) => s.show)
  const symbol = useWorkspace((s) => s.symbol)
  const active = alerts?.filter((a) => a.active) ?? []
  const inactive = alerts?.filter((a) => !a.active) ?? []

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2 sm:px-4 sm:pt-3.5">
        <div>
          <h2 className="hidden text-[13.5px] font-semibold md:block">Alerts</h2>
          <p className="text-[11px] text-subtle">{active.length} active</p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => show({ symbol, kind: 'price' })}>
          <Plus /> New
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {isLoading && (
          <div className="space-y-2 p-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-[76px]" />
            ))}
          </div>
        )}
        {!isLoading && !alerts?.length && (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <div className="flex size-11 items-center justify-center rounded-md border border-border bg-surface-2">
              <BellRing className="size-5 text-muted" />
            </div>
            <p className="text-sm font-medium">No alerts yet</p>
            <p className="text-[13px] leading-snug text-muted">Right-click the chart or a drawing to set one, or use the Alert button.</p>
          </div>
        )}
        <AnimatePresence initial={false}>
          {[...active, ...inactive].map((a) => (
            <AlertCard key={a.id} alert={a} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}

function AlertCard({ alert: a }: { alert: Alert }) {
  const update = useUpdateAlert()
  const remove = useDeleteAlert()
  const setSymbol = useWorkspace((s) => s.setSymbol)
  const tone = a.status === 'active' ? 'up' : a.status === 'triggered' ? 'accent' : a.status === 'paused' ? 'neutral' : 'warn'

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 16, transition: { duration: 0.15 } }}
      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
      className={cn('group mb-1.5 rounded-md border border-border bg-surface-2/40 p-3 transition-colors duration-150 hover:border-border-strong', !a.active && 'opacity-60')}
    >
      <div className="flex items-start gap-2.5">
        <span className={cn('mt-1.5 size-[7px] shrink-0 rounded-full', a.active ? 'bg-up' : 'bg-subtle')} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <button onClick={() => setSymbol(a.symbol)} data-dense className="truncate text-[13px] font-medium transition-colors hover:text-accent">
              {a.name}
            </button>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
            <span className="font-medium text-foreground/80">{displaySymbol(a.symbol)}</span>
            <span className="tabular">{describe(a)}</span>
            <span>· {a.timeframe}</span>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <Badge tone={tone} className="capitalize">{a.status}</Badge>
            <span className="text-[10px] text-subtle">
              {a.triggerCount > 0 ? `fired ${a.triggerCount}× · ${timeAgo(a.lastTriggeredAt)}` : 'not fired yet'}
            </span>
          </div>
          {a.lastError && (
            <p className="mt-1.5 flex items-start gap-1 text-[11px] text-warn">
              <CircleAlert className="mt-px size-3 shrink-0" />
              {a.lastError}
            </p>
          )}
        </div>
        <div className="flex transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
          <Tooltip content={a.active ? 'Pause' : 'Resume'}>
            <button
              onClick={() => update.mutate({ id: a.id, active: !a.active })}
              data-tap
              aria-label={a.active ? 'Pause alert' : 'Resume alert'}
              className="step rounded-sm p-1.5 text-muted hover:bg-elevated hover:text-foreground"
            >
              {a.active ? <Pause className="size-3.5" /> : a.status === 'triggered' ? <BellOff className="size-3.5" /> : <Play className="size-3.5" />}
            </button>
          </Tooltip>
          <Tooltip content="Delete">
            <button onClick={() => remove.mutate(a.id)} data-tap aria-label="Delete alert" className="step rounded-sm p-1.5 text-muted hover:bg-down/10 hover:text-down">
              <Trash2 className="size-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>
    </motion.div>
  )
}
