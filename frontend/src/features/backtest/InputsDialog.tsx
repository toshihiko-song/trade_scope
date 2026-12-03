/** Edit a strategy's `input.*` values for the tester; nothing re-runs until Apply. */
import { Settings2 } from 'lucide-react'
import { useState } from 'react'

import { InputControl } from '@/features/indicators/InputControl'
import type { ScriptInput } from '@/shared/lib/types'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogFooter, Tooltip } from '@/shared/ui/overlays'

interface Props {
  title: string
  /** Input declarations from the last run (null until the first run finishes). */
  specs: ScriptInput[] | null
  values: Record<string, unknown>
  onApply: (values: Record<string, unknown> | null) => void
}

const same = (a: unknown, b: unknown) => a === b || (a !== null && b !== null && String(a) === String(b))

export function InputsDialog({ title, specs, values, onApply }: Props) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Record<string, unknown>>({})
  const list = specs ?? []
  const current = (s: ScriptInput) => values[s.id] ?? values[s.title] ?? s.defval
  const changed = list.filter((s) => !same(current(s), s.defval)).length

  // Group fields as the script's `group=` arguments do.
  const groups = new Map<string, ScriptInput[]>()
  for (const s of list) {
    const g = s.group ?? ''
    groups.set(g, [...(groups.get(g) ?? []), s])
  }

  const show = (o: boolean) => {
    // Seed the form with the values in effect every time it opens.
    if (o) setDraft(Object.fromEntries(list.map((s) => [s.id, current(s)])))
    setOpen(o)
  }

  return (
    <Dialog open={open} onOpenChange={show}>
      <Tooltip content={specs ? 'Strategy inputs' : 'Available after the first run'}>
        <span>
          <Button size="sm" variant="ghost" className="gap-1.5" disabled={!specs?.length} onClick={() => show(true)}>
            <Settings2 className="size-3.5" />
            Inputs
            {changed > 0 && <span className="rounded bg-accent/20 px-1 text-[10px] text-accent">{changed}</span>}
          </Button>
        </span>
      </Tooltip>
      <DialogContent title={title} description="Inputs for this backtest" className="w-[min(480px,calc(100vw-2rem))]">
        <div className="max-h-[60vh] overflow-y-auto px-6 py-4">
          {[...groups].map(([group, items]) => (
            <section key={group || '_'} className="mb-4 last:mb-0">
              {group && <p className="mb-2 text-[10px] font-semibold tracking-widest text-subtle uppercase">{group}</p>}
              <div className="grid gap-3">
                {items.map((spec) => (
                  <div key={spec.id} className="relative">
                    {!same(draft[spec.id], spec.defval) && (
                      <span className="absolute top-1.5 -left-3 size-1.5 rounded-full bg-accent" title="Changed from the script's default" />
                    )}
                    <InputControl spec={spec} value={draft[spec.id]} onChange={(v) => setDraft((d) => ({ ...d, [spec.id]: v }))} />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setDraft(Object.fromEntries(list.map((s) => [s.id, s.defval])))}>
            Reset defaults
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              const diff = Object.fromEntries(list.filter((s) => !same(draft[s.id], s.defval)).map((s) => [s.id, draft[s.id]]))
              onApply(Object.keys(diff).length ? diff : null)
              setOpen(false)
            }}
          >
            Apply &amp; run
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
