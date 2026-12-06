import { zodResolver } from '@hookform/resolvers/zod'
import { Bell, Disc, Mail, MessageCircle, Monitor, Send } from 'lucide-react'
import { useEffect } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { useCreateAlert } from '@/features/alerts/api'
import { useAlertDialog } from '@/features/alerts/dialogStore'
import { TF_LABEL } from '@/features/chart/period'
import { ALL_TIMEFRAMES, useQuotes } from '@/features/market/api'
import { runScript, useScripts } from '@/features/scripts/api'
import { usePreferences } from '@/features/settings/api'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol } from '@/shared/lib/format'
import type { AlertInput, Channel } from '@/shared/lib/types'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Field, Input, Textarea } from '@/shared/ui/input'
import { Dialog, DialogContent, DialogFooter, Select } from '@/shared/ui/overlays'
import { useQuery } from '@tanstack/react-query'

const schema = z
  .object({
    name: z.string().min(1, 'Give the alert a name').max(120),
    symbol: z.string().min(3),
    timeframe: z.string(),
    kind: z.enum(['price', 'drawing', 'change', 'script']),
    operator: z.enum(['crossing', 'crossing_up', 'crossing_down', 'greater_than', 'less_than', 'up', 'down', 'either']),
    value: z.number().nullable().optional(),
    bars: z.number().int().min(1).max(1000).nullable().optional(),
    drawingId: z.string().nullable().optional(),
    scriptId: z.number().nullable().optional(),
    conditionId: z.string().nullable().optional(),
    frequency: z.enum(['once', 'once_per_bar', 'once_per_bar_close', 'every_time']),
    cooldownSeconds: z.number().int().min(0).max(86400),
    channels: z.array(z.enum(['inapp', 'telegram', 'discord', 'desktop', 'email'])).min(1),
    message: z.string().max(2000),
    expiresAt: z.string().nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'price' && (v.value === null || v.value === undefined || Number.isNaN(v.value)))
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Enter a price' })
    if (v.kind === 'change' && (!v.value || !v.bars)) ctx.addIssue({ code: 'custom', path: ['value'], message: 'Enter a % and bar count' })
    if (v.kind === 'script' && (!v.scriptId || !v.conditionId)) ctx.addIssue({ code: 'custom', path: ['conditionId'], message: 'Pick a condition' })
  })

type FormValues = z.infer<typeof schema>

const CHANNELS: { id: Channel; label: string; icon: typeof Bell }[] = [
  { id: 'inapp', label: 'In-app', icon: Bell },
  { id: 'telegram', label: 'Telegram', icon: Send },
  { id: 'discord', label: 'Discord', icon: MessageCircle },
  { id: 'desktop', label: 'Desktop', icon: Monitor },
  { id: 'email', label: 'Email', icon: Mail },
]

const OPERATORS = {
  level: [
    { value: 'crossing', label: 'Crossing' },
    { value: 'crossing_up', label: 'Crossing up' },
    { value: 'crossing_down', label: 'Crossing down' },
    { value: 'greater_than', label: 'Greater than' },
    { value: 'less_than', label: 'Less than' },
  ],
  change: [
    { value: 'up', label: 'Moves up' },
    { value: 'down', label: 'Moves down' },
    { value: 'either', label: 'Moves either way' },
  ],
}

const FREQUENCIES = [
  { value: 'once', label: 'Only once' },
  { value: 'once_per_bar', label: 'Once per bar' },
  { value: 'once_per_bar_close', label: 'Once per bar close' },
  { value: 'every_time', label: 'Every time (with cooldown)' },
]

export function CreateAlertDialog() {
  const { open, prefill, context, close } = useAlertDialog()
  const create = useCreateAlert()
  const { data: prefs } = usePreferences()
  const { data: scripts = [] } = useScripts()
  const chartSymbol = useWorkspace((s) => s.symbol)
  const lastPrice = useQuotes([prefill.symbol ?? chartSymbol])[prefill.symbol ?? chartSymbol]?.last ?? null

  const defaults = (): FormValues => ({
    name: prefill.name ?? `${displaySymbol(prefill.symbol ?? chartSymbol)} alert`,
    symbol: prefill.symbol ?? chartSymbol,
    timeframe: prefill.timeframe ?? '1m',
    kind: prefill.kind ?? 'price',
    operator: prefill.operator ?? (prefill.kind === 'change' ? 'up' : 'crossing'),
    value: prefill.value ?? ((prefill.kind ?? 'price') === 'price' ? lastPrice : null),
    bars: prefill.bars ?? (prefill.kind === 'change' ? 5 : null),
    drawingId: prefill.drawingId ?? null,
    scriptId: prefill.scriptId ?? null,
    conditionId: prefill.conditionId ?? null,
    frequency: prefill.frequency ?? 'once',
    cooldownSeconds: prefill.cooldownSeconds ?? 60,
    channels: prefill.channels ?? ['inapp', ...(prefs?.telegramEnabled ? (['telegram'] as Channel[]) : [])],
    message: prefill.message ?? '',
    expiresAt: null,
  })

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults() })
  const { register, control, handleSubmit, reset, setValue, formState } = form
  useEffect(() => {
    if (open) reset(defaults())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const kind = useWatch({ control, name: 'kind' })
  const scriptId = useWatch({ control, name: 'scriptId' })
  const symbol = useWatch({ control, name: 'symbol' })
  const timeframe = useWatch({ control, name: 'timeframe' })
  const frequency = useWatch({ control, name: 'frequency' })

  // For script alerts, list the script's alertcondition()s (and alert() calls).
  const conditions = useQuery({
    queryKey: ['alert-conditions', scriptId, symbol, timeframe, prefill.scriptInputs],
    queryFn: () => runScript({ scriptId: scriptId!, symbol, timeframe, inputs: prefill.scriptInputs ?? {}, limit: 300 }),
    enabled: open && kind === 'script' && Boolean(scriptId),
    staleTime: 60_000,
  })
  const conditionOptions = [
    ...(conditions.data?.alertconditions.map((c) => ({ value: c.id, label: c.title })) ?? []),
    ...(conditions.data?.alerts.length ? [{ value: 'alert()', label: 'Any alert() call' }] : []),
  ]

  const onSubmit = handleSubmit((v) => {
    const body: AlertInput = {
      ...v,
      value: v.value ?? null,
      bars: v.kind === 'change' ? v.bars : null,
      scriptInputs: v.kind === 'script' ? (prefill.scriptInputs ?? {}) : null,
      expiresAt: v.expiresAt ? new Date(v.expiresAt).toISOString() : null,
    }
    create.mutate(body, {
      onSuccess: () => {
        toast.success('Alert created', { description: v.name })
        close()
      },
      onError: (e) => toast.error('Could not create alert', { description: e.message }),
    })
  })

  const channelConfigured = (c: Channel) =>
    c === 'inapp' ||
    (c === 'telegram' && prefs?.telegramEnabled) ||
    (c === 'discord' && prefs?.discordEnabled) ||
    (c === 'desktop' && prefs?.desktopEnabled) ||
    (c === 'email' && prefs?.emailEnabled)

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent title="Create alert" description={`${displaySymbol(symbol)} · ${symbol.split(':')[0]}`} className="sm:w-[min(520px,calc(100vw-2rem))]">
        <form onSubmit={onSubmit}>
          <div className="grid gap-4 px-5 py-4 sm:gap-5 sm:px-6 sm:py-5">
            <Field label="Condition">
              <Controller
                control={control}
                name="kind"
                render={({ field }) => (
                  <div className="grid grid-cols-4 gap-1 rounded-md bg-surface-2/60 p-1">
                    {(['price', 'drawing', 'change', 'script'] as const).map((k) => (
                      <button
                        type="button"
                        key={k}
                        disabled={k === 'drawing' && !prefill.drawingId}
                        onClick={() => {
                          field.onChange(k)
                          setValue('operator', k === 'change' ? 'up' : 'crossing')
                          if (k === 'script') setValue('frequency', 'once_per_bar_close')
                        }}
                        className={cn(
                          'h-8 rounded-sm text-[12px] font-medium capitalize transition-colors duration-150 disabled:opacity-30',
                          field.value === k ? 'border border-border-strong bg-elevated text-foreground' : 'text-muted hover:text-foreground',
                        )}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                )}
              />
            </Field>

            {(kind === 'price' || kind === 'drawing') && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="When price is">
                  <Controller control={control} name="operator" render={({ field }) => <Select value={field.value} onValueChange={field.onChange} options={OPERATORS.level} />} />
                </Field>
                {kind === 'price' ? (
                  <Field label="Value">
                    <Input type="number" step="any" {...register('value', { setValueAs: (v) => (v === '' ? null : Number(v)) })} />
                  </Field>
                ) : (
                  <Field label="Drawing">
                    <div className="flex h-9 items-center rounded-md border border-border bg-surface-2/40 px-2.5 text-[13.5px] text-muted">{context?.drawingLabel ?? 'Selected drawing'}</div>
                  </Field>
                )}
              </div>
            )}

            {kind === 'change' && (
              <div className="grid grid-cols-3 gap-3">
                <Field label="Direction">
                  <Controller control={control} name="operator" render={({ field }) => <Select value={field.value} onValueChange={field.onChange} options={OPERATORS.change} />} />
                </Field>
                <Field label="By %">
                  <Input type="number" step="any" {...register('value', { setValueAs: (v) => (v === '' ? null : Number(v)) })} />
                </Field>
                <Field label="Within bars">
                  <Input type="number" {...register('bars', { setValueAs: (v) => (v === '' ? null : Number(v)) })} />
                </Field>
              </div>
            )}

            {kind === 'script' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Script">
                  <Controller
                    control={control}
                    name="scriptId"
                    render={({ field }) => (
                      <Select
                        value={field.value ? String(field.value) : ''}
                        onValueChange={(v) => {
                          field.onChange(Number(v))
                          setValue('conditionId', null)
                        }}
                        placeholder="Choose a script"
                        options={scripts.map((s) => ({ value: String(s.id), label: s.name }))}
                      />
                    )}
                  />
                </Field>
                <Field label="Alert condition">
                  <Controller
                    control={control}
                    name="conditionId"
                    render={({ field }) => (
                      <Select
                        value={field.value ?? ''}
                        onValueChange={field.onChange}
                        placeholder={conditions.isFetching ? 'Loading…' : conditionOptions.length ? 'Choose' : 'No conditions'}
                        options={conditionOptions}
                      />
                    )}
                  />
                </Field>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Timeframe">
                <Controller
                  control={control}
                  name="timeframe"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange} options={ALL_TIMEFRAMES.map((t) => ({ value: t, label: TF_LABEL[t] }))} />
                  )}
                />
              </Field>
              <Field label="Trigger">
                <Controller control={control} name="frequency" render={({ field }) => <Select value={field.value} onValueChange={field.onChange} options={FREQUENCIES} />} />
              </Field>
            </div>
            {frequency === 'every_time' && (
              <Field label="Cooldown (seconds)">
                <Input type="number" {...register('cooldownSeconds', { valueAsNumber: true })} />
              </Field>
            )}

            <Field label="Notify via" hint="Configure Telegram, Discord and email in Settings.">
              <Controller
                control={control}
                name="channels"
                render={({ field }) => (
                  <div className="flex flex-wrap gap-1.5">
                    {CHANNELS.map((c) => {
                      const on = field.value.includes(c.id)
                      const ready = channelConfigured(c.id)
                      return (
                        <button
                          type="button"
                          key={c.id}
                          onClick={() => field.onChange(on ? field.value.filter((x) => x !== c.id) : [...field.value, c.id])}
                          className={cn(
                            'step flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium',
                            on ? 'border-accent/50 bg-accent/10 text-foreground' : 'border-border text-muted hover:border-border-strong hover:text-foreground',
                            !ready && 'opacity-50',
                          )}
                          title={ready ? undefined : 'Not configured yet'}
                        >
                          <c.icon className="size-3.5" />
                          {c.label}
                          {on && <Disc className="size-2.5 fill-accent text-accent" />}
                        </button>
                      )
                    })}
                  </div>
                )}
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <Field label="Name">
                <Input {...register('name')} />
              </Field>
              <Field label="Expires">
                <Input type="datetime-local" {...register('expiresAt')} className="w-full sm:w-48" />
              </Field>
            </div>
            <Field label="Message" hint="Placeholders: {{ticker}} {{price}} {{time}} {{timeframe}} {{condition}}">
              <Textarea rows={2} placeholder="{{ticker}} {{condition}} — price {{price}}" {...register('message')} />
            </Field>
            {Object.values(formState.errors)[0] && (
              <p className="text-[13px] text-down">{String(Object.values(formState.errors)[0]?.message ?? 'Check the form')}</p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={create.isPending}>
              <Bell /> Create alert
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
