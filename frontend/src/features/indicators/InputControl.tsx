/** One form control for a script `input.*` declaration (shared by study settings and the strategy tester). */
import type { ScriptInput } from '@/shared/lib/types'
import { Field, Input, Switch } from '@/shared/ui/input'
import { Select } from '@/shared/ui/overlays'

export function InputControl({ spec, value, onChange }: { spec: ScriptInput; value: unknown; onChange: (v: unknown) => void }) {
  if (spec.type === 'bool') {
    return (
      <label className="flex items-center justify-between gap-4">
        <span className="text-sm">{spec.title}</span>
        <Switch checked={Boolean(value)} onCheckedChange={onChange} />
      </label>
    )
  }
  if (spec.options?.length) {
    return (
      <Field label={spec.title}>
        <Select
          value={String(value)}
          onValueChange={(v) => onChange(spec.type === 'int' || spec.type === 'float' ? Number(v) : v)}
          options={spec.options.map((o) => ({ value: String(o), label: String(o) }))}
        />
      </Field>
    )
  }
  if (spec.type === 'color') {
    const hex = String(value ?? '#5ab9fc').slice(0, 7)
    return (
      <Field label={spec.title}>
        <div className="flex items-center gap-2">
          <input type="color" value={hex} onChange={(e) => onChange(e.target.value)} className="size-9 cursor-pointer rounded-md border border-border bg-transparent" />
          <Input value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className="tabular" />
        </div>
      </Field>
    )
  }
  if (spec.type === 'int' || spec.type === 'float') {
    return (
      <Field label={spec.title} hint={spec.tooltip}>
        <Input
          type="number"
          value={value === undefined || value === null ? '' : String(value)}
          min={spec.minval}
          max={spec.maxval}
          step={spec.step ?? (spec.type === 'int' ? 1 : 0.1)}
          onChange={(e) => onChange(e.target.value === '' ? spec.defval : Number(e.target.value))}
        />
      </Field>
    )
  }
  return (
    <Field label={spec.title}>
      <Input value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}
