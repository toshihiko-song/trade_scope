import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import type { ComponentProps } from 'react'

import { cn } from '@/shared/lib/utils'

/*
 * One button, five weights. Exactly one filled accent button marks the main action in any view;
 * everything else is a tonal or quiet button. Never a gradient, a glow or a third fill.
 *
 * Hover steps the fill toward the ink and lifts the box 1px; a press sinks it 1px below rest.
 * The move is in `.step` (index.css) so it is identical on every control and disabled on touch.
 */
const buttonVariants = cva(
  'step relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium select-none outline-none disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-accent-foreground hover:brightness-[1.08] active:brightness-100',
        secondary: 'border border-border-strong bg-surface-2 text-foreground hover:bg-elevated',
        ghost: 'text-muted hover:bg-surface-2 hover:text-foreground',
        outline: 'border border-border-strong text-foreground hover:bg-surface-2',
        danger: 'border border-down/30 bg-down/12 text-down hover:bg-down/20',
      },
      size: {
        sm: 'h-8 px-2.5 text-[12.5px]',
        md: 'h-9 px-3.5 text-[13.5px]',
        lg: 'h-11 px-5 text-[15px]',
        icon: 'size-9',
        'icon-sm': 'size-7 rounded-sm [&_svg]:size-3.5',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export function Button({ className, variant, size, asChild, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button'
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />
}

export { buttonVariants }
