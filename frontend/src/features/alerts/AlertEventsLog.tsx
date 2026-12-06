import { Check, Trash2, X } from 'lucide-react'

import { useAlertEvents, useClearEvents } from '@/features/alerts/api'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol, formatPrice } from '@/shared/lib/format'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Tooltip } from '@/shared/ui/overlays'

export function AlertEventsLog() {
  const { data: events = [] } = useAlertEvents()
  const clear = useClearEvents()
  const setSymbol = useWorkspace((s) => s.setSymbol)

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-3 py-2 sm:px-4">
        <span className="text-[11px] text-subtle">{events.length} events</span>
        {events.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => clear.mutate()}>
            <Trash2 /> Clear
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {events.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted">Triggered alerts will appear here.</p>
        ) : (
          <table className="w-full min-w-[720px] text-[12px]">
            <thead className="sticky top-0 bg-surface text-left text-[11px] font-medium text-subtle">
              <tr>
                <th className="px-4 py-1.5 font-semibold">Time</th>
                <th className="px-2 py-1.5 font-semibold">Alert</th>
                <th className="px-2 py-1.5 font-semibold">Symbol</th>
                <th className="px-2 py-1.5 text-right font-semibold">Price</th>
                <th className="px-2 py-1.5 font-semibold">Message</th>
                <th className="px-4 py-1.5 font-semibold">Delivery</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className="border-t border-border/60 transition-colors hover:bg-surface-2/60">
                  <td className="tabular px-4 py-2 whitespace-nowrap text-muted">{new Date(e.createdAt).toLocaleString()}</td>
                  <td className="px-2 py-2 font-medium">{e.alertName}</td>
                  <td className="px-2 py-2">
                    <button onClick={() => setSymbol(e.symbol)} data-dense className="font-medium transition-colors hover:text-accent">
                      {displaySymbol(e.symbol)}
                    </button>
                  </td>
                  <td className="tabular px-2 py-2 text-right">{formatPrice(e.price)}</td>
                  <td className="max-w-md truncate px-2 py-2 text-muted">{e.message}</td>
                  <td className="px-4 py-2">
                    <div className="flex gap-1">
                      {Object.entries(e.deliveries).map(([ch, res]) => (
                        <Tooltip key={ch} content={res === 'ok' ? `${ch}: delivered` : `${ch}: ${res}`}>
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-sm px-1.5 py-px text-[10px] font-medium',
                              res === 'ok' ? 'bg-up/12 text-up' : 'bg-down/12 text-down',
                            )}
                          >
                            {res === 'ok' ? <Check className="size-2.5" /> : <X className="size-2.5" />}
                            {ch}
                          </span>
                        </Tooltip>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
