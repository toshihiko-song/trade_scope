import { useState } from 'react'

import type { StudyState } from '@/features/indicators/useStudies'
import { Button } from '@/shared/ui/button'
import { InputControl } from '@/features/indicators/InputControl'
import { Dialog, DialogContent, DialogFooter } from '@/shared/ui/overlays'

interface Props {
  state: StudyState
  open: boolean
  onOpenChange: (open: boolean) => void
  onApply: (inputs: Record<string, unknown>) => void
}

/** Form generated from the script's `input.*` declarations. */
export function StudySettingsDialog({ state, open, onOpenChange, onApply }: Props) {
  const specs = state.result?.inputs ?? []
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(specs.map((s) => [s.id, state.study.inputs[s.id] ?? state.study.inputs[s.title] ?? s.value])),
  )
  const set = (id: string, v: unknown) => setValues((m) => ({ ...m, [id]: v }))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={state.result?.meta.title ?? state.study.name} description="Inputs" className="sm:w-[min(440px,calc(100vw-2rem))]">
        <div className="grid gap-4 px-5 py-4 sm:px-6 sm:py-5">
          {specs.length === 0 && <p className="text-sm text-muted">This script has no inputs.</p>}
          {specs.map((spec) => (
            <InputControl key={spec.id} spec={spec} value={values[spec.id]} onChange={(v) => set(spec.id, v)} />
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setValues(Object.fromEntries(specs.map((s) => [s.id, s.defval])))}>
            Reset defaults
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onApply(values)
              onOpenChange(false)
            }}
          >
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
