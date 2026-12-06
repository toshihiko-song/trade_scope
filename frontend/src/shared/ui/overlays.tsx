/** Dialog, Popover, Tooltip, DropdownMenu, Select and Tabs, styled for TradeScope. */
import { Check, ChevronDown, X } from 'lucide-react'
import {
  Dialog as DialogPrimitive,
  DropdownMenu as MenuPrimitive,
  Popover as PopoverPrimitive,
  Select as SelectPrimitive,
  Tabs as TabsPrimitive,
  Tooltip as TooltipPrimitive,
} from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/shared/lib/utils'

/* Every floating surface: one blurred elevated ground, one hairline, one opening move. */
const floating =
  'float z-50 rounded-md text-[13.5px] text-foreground outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-[0.98] data-[state=open]:zoom-in-[0.98] data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1 data-[side=left]:slide-in-from-right-1 data-[side=right]:slide-in-from-left-1 duration-150 ease-[cubic-bezier(.2,.8,.2,1)]'

/* ---- Dialog ------------------------------------------------------------------------------ */

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

/**
 * A centred panel on a desktop, a bottom sheet on a phone (where a centred box leaves the
 * keyboard nowhere to go). Callers set their desktop width with an `sm:w-[…]` class so the
 * sheet keeps the full width below that.
 */
export function DialogContent({
  className,
  children,
  title,
  description,
  hideClose,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { title: ReactNode; description?: ReactNode; hideClose?: boolean }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 duration-200" />
      <DialogPrimitive.Content
        className={cn(
          'panel fixed z-50 flex flex-col outline-none',
          // phone: a sheet off the bottom edge
          'inset-x-0 bottom-0 max-h-[92dvh] rounded-t-xl border-b-0 pb-[env(safe-area-inset-bottom)]',
          'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
          'data-[state=open]:slide-in-from-bottom-4 data-[state=closed]:slide-out-to-bottom-4',
          // desktop: a centred panel
          'sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[88vh] sm:w-[min(560px,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2',
          'sm:rounded-xl sm:border-b sm:pb-0 sm:data-[state=closed]:zoom-out-[0.98] sm:data-[state=open]:zoom-in-[0.98]',
          'sm:data-[state=open]:slide-in-from-bottom-0 sm:data-[state=closed]:slide-out-to-bottom-0',
          'duration-200 ease-[cubic-bezier(.22,1,.36,1)]',
          className,
        )}
        {...props}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 pt-4 pb-3.5 sm:px-6 sm:pt-5 sm:pb-4">
          <div className="min-w-0 space-y-1">
            <DialogPrimitive.Title className="text-[15px] font-semibold">{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="text-[12.5px] leading-snug text-muted">{description}</DialogPrimitive.Description>
            ) : (
              <DialogPrimitive.Description className="sr-only">{String(title)}</DialogPrimitive.Description>
            )}
          </div>
          {!hideClose && (
            <DialogPrimitive.Close
              data-tap
              aria-label="Close"
              className="step -mr-1.5 rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <X className="size-4" />
            </DialogPrimitive.Close>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex flex-col-reverse gap-2 border-t border-border px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6 sm:py-4',
        '[&>button]:w-full sm:[&>button]:w-auto',
        className,
      )}
      {...props}
    />
  )
}

/* ---- Popover ----------------------------------------------------------------------------- */

export const Popover = PopoverPrimitive.Root
export const PopoverTrigger = PopoverPrimitive.Trigger
export const PopoverAnchor = PopoverPrimitive.Anchor

export function PopoverContent({ className, sideOffset = 8, collisionPadding = 12, ...props }: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(floating, 'max-w-[calc(100vw-1.5rem)] p-3', className)}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}

/* ---- Tooltip ----------------------------------------------------------------------------- */

export const TooltipProvider = TooltipPrimitive.Provider

export function Tooltip({
  content,
  children,
  side = 'top',
  shortcut,
}: {
  content: ReactNode
  children: ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
  shortcut?: string
}) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        {/* A tooltip repeats what a control is; on a touch screen it never opens, so no
            information lives only here. */}
        <TooltipPrimitive.Content
          side={side}
          sideOffset={8}
          collisionPadding={10}
          className={cn(floating, 'hidden items-center gap-2 px-2 py-1 text-[12px] font-medium sm:flex')}
        >
          {content}
          {shortcut ? <span className="font-mono text-[10.5px] text-subtle">{shortcut}</span> : null}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}

/* ---- Dropdown menu ----------------------------------------------------------------------- */

export const Menu = MenuPrimitive.Root
export const MenuTrigger = MenuPrimitive.Trigger
export const MenuGroup = MenuPrimitive.Group

export function MenuContent({ className, sideOffset = 6, collisionPadding = 12, ...props }: ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(floating, 'max-h-[70vh] min-w-44 overflow-y-auto p-1', className)}
        {...props}
      />
    </MenuPrimitive.Portal>
  )
}

export function MenuItem({ className, danger, ...props }: ComponentProps<typeof MenuPrimitive.Item> & { danger?: boolean }) {
  return (
    <MenuPrimitive.Item
      className={cn(
        'flex cursor-default items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] outline-none select-none transition-colors duration-100 [&_svg]:size-4 [&_svg]:text-muted',
        'data-[highlighted]:bg-surface-2 data-[disabled]:opacity-40',
        danger && 'text-down [&_svg]:text-down data-[highlighted]:bg-down/10',
        className,
      )}
      {...props}
    />
  )
}

export function MenuLabel({ className, ...props }: ComponentProps<typeof MenuPrimitive.Label>) {
  return <MenuPrimitive.Label className={cn('px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-subtle', className)} {...props} />
}

export function MenuSeparator() {
  return <MenuPrimitive.Separator className="-mx-1 my-1 h-px bg-border" />
}

/* ---- Select ------------------------------------------------------------------------------ */

export function Select({
  value,
  onValueChange,
  options,
  className,
  placeholder,
}: {
  value: string
  onValueChange: (value: string) => void
  options: { value: string; label: ReactNode }[]
  className?: string
  placeholder?: string
}) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange}>
      <SelectPrimitive.Trigger
        className={cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-border bg-surface-2/50 px-2.5 text-[13.5px] outline-none',
          'transition-[border-color,box-shadow] duration-150 hover:border-border-strong focus:border-accent focus:shadow-[0_0_0_3px_var(--glow)] data-[placeholder]:text-subtle',
          className,
        )}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon>
          <ChevronDown className="size-3.5 text-muted" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={6}
          collisionPadding={12}
          className={cn(floating, 'max-h-72 min-w-(--radix-select-trigger-width) p-1')}
        >
          <SelectPrimitive.Viewport>
            {options.map((o) => (
              <SelectPrimitive.Item
                key={o.value}
                value={o.value}
                className="relative flex cursor-default items-center rounded-sm py-1.5 pr-8 pl-2.5 text-[13px] outline-none select-none transition-colors duration-100 data-[highlighted]:bg-surface-2"
              >
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-2">
                  <Check className="size-3.5 text-accent" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}

/* ---- Tabs -------------------------------------------------------------------------------- */

export const Tabs = TabsPrimitive.Root
export const TabsContent = TabsPrimitive.Content

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn('inline-flex items-center gap-0.5 rounded-md bg-surface-2/70 p-0.5', className)} {...props} />
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-sm px-3 text-[12.5px] font-medium text-muted transition-colors duration-150 outline-none',
        'hover:text-foreground data-[state=active]:bg-elevated data-[state=active]:text-foreground data-[state=active]:shadow-sm',
        className,
      )}
      {...props}
    />
  )
}
