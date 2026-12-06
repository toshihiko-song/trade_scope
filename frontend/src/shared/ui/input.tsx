import { Label as LabelPrimitive, Separator as SeparatorPrimitive, Switch as SwitchPrimitive } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/shared/lib/utils'

/* One field recipe: a hairline at rest, the accent border and a soft ring on focus. */
const field =
  'w-full min-w-0 rounded-md border border-border bg-surface-2/50 text-foreground placeholder:text-subtle outline-none ' +
  'transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(.2,.8,.2,1)] ' +
  'hover:border-border-strong focus:border-accent focus:bg-surface-2 focus:shadow-[0_0_0_3px_var(--glow)] ' +
  'disabled:cursor-not-allowed disabled:opacity-50'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(field, 'h-9 px-2.5 text-[13.5px] [&[type=number]]:tabular', className)} {...props} />
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(field, 'min-h-20 px-2.5 py-2 text-[13.5px] leading-relaxed', className)} {...props} />
}

export function Label({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) {
  return <LabelPrimitive.Root className={cn('text-[12px] font-medium text-muted select-none', className)} {...props} />
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label>{label}</Label>
      {children}
      {hint ? <p className="text-[12px] leading-snug text-subtle">{hint}</p> : null}
    </div>
  )
}

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-tap
      className={cn(
        'peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-border-strong bg-surface-2 transition-colors duration-150',
        'data-[state=checked]:border-accent data-[state=checked]:bg-accent',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-3.5 translate-x-[3px] rounded-full bg-white shadow-sm transition-transform duration-[180ms] ease-[cubic-bezier(.2,.8,.2,1)] data-[state=checked]:translate-x-[19px]" />
    </SwitchPrimitive.Root>
  )
}

export function Separator({ className, orientation = 'horizontal', ...props }: ComponentProps<typeof SeparatorPrimitive.Root>) {
  return (
    <SeparatorPrimitive.Root
      orientation={orientation}
      className={cn('shrink-0 bg-border', orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px', className)}
      {...props}
    />
  )
}

export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      className={cn(
        'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-sm border border-border-strong bg-surface-2 px-1 font-mono text-[10px] font-medium text-muted',
        className,
      )}
      {...props}
    />
  )
}

/* A status chip. Sentence case: a tracked-capitals tag reads like a sticker, not an instrument. */
export function Badge({ className, tone = 'neutral', ...props }: ComponentProps<'span'> & { tone?: 'neutral' | 'up' | 'down' | 'accent' | 'warn' }) {
  const tones = {
    neutral: 'border-border bg-surface-2 text-muted',
    up: 'border-up/25 bg-up/10 text-up',
    down: 'border-down/25 bg-down/10 text-down',
    accent: 'border-accent/30 bg-accent/10 text-accent',
    warn: 'border-warn/30 bg-warn/10 text-warn',
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm border px-1.5 py-px text-[11px] font-medium',
        tones[tone],
        className,
      )}
      {...props}
    />
  )
}

export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('skeleton rounded-md', className)} {...props} />
}
