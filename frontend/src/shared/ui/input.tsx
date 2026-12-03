import { Label as LabelPrimitive, Separator as SeparatorPrimitive, Switch as SwitchPrimitive } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/shared/lib/utils'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-border bg-surface-2/60 px-3 text-sm text-foreground placeholder:text-subtle',
        'transition-[border-color,box-shadow,background] duration-200 outline-none',
        'hover:border-border-strong focus:border-accent/60 focus:bg-surface-2 focus:shadow-[0_0_0_3px_var(--glow)]',
        'disabled:opacity-50 [&[type=number]]:tabular',
        className,
      )}
      {...props}
    />
  )
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      className={cn(
        'min-h-20 w-full rounded-md border border-border bg-surface-2/60 px-3 py-2 text-sm placeholder:text-subtle outline-none',
        'transition-[border-color,box-shadow] duration-200 hover:border-border-strong focus:border-accent/60 focus:shadow-[0_0_0_3px_var(--glow)]',
        className,
      )}
      {...props}
    />
  )
}

export function Label({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      className={cn('text-xs font-medium tracking-wide text-muted select-none', className)}
      {...props}
    />
  )
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label>{label}</Label>
      {children}
      {hint ? <p className="text-[11px] text-subtle">{hint}</p> : null}
    </div>
  )
}

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        'peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-border-strong bg-surface-2 transition-colors duration-200',
        'data-[state=checked]:border-transparent data-[state=checked]:accent-gradient',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-4 translate-x-0.5 rounded-full bg-white shadow-md transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] data-[state=checked]:translate-x-[17px]" />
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
        'inline-flex h-5 min-w-5 items-center justify-center rounded border border-border-strong bg-surface-2 px-1 font-mono text-[10px] text-muted',
        className,
      )}
      {...props}
    />
  )
}

export function Badge({ className, tone = 'neutral', ...props }: ComponentProps<'span'> & { tone?: 'neutral' | 'up' | 'down' | 'accent' | 'warn' }) {
  const tones = {
    neutral: 'bg-surface-2 text-muted border-border',
    up: 'bg-up/12 text-up border-up/20',
    down: 'bg-down/12 text-down border-down/20',
    accent: 'bg-accent/12 text-accent border-accent/25',
    warn: 'bg-warn/12 text-warn border-warn/25',
  }
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-sm border px-1.5 py-px text-[10px] font-semibold tracking-wide uppercase', tones[tone], className)}
      {...props}
    />
  )
}

export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('skeleton rounded-md', className)} {...props} />
}
