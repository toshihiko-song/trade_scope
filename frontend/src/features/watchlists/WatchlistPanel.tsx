import { closestCenter, DndContext, type DragEndEvent, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { restrictToVerticalAxis } from '@dnd-kit/modifiers'
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useVirtualizer } from '@tanstack/react-virtual'
import { GripVertical, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react'
import { motion } from 'motion/react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'

import { SymbolAvatar } from '@/features/chart/ChartHeader'
import { useQuotes } from '@/features/market/api'
import {
  useCreateWatchlist,
  useDeleteWatchlist,
  useRemoveFromWatchlist,
  useRenameWatchlist,
  useReorderItems,
  useWatchlists,
} from '@/features/watchlists/api'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol, formatPct, formatPrice, marketLabel } from '@/shared/lib/format'
import type { Quote, WatchlistItem } from '@/shared/lib/types'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Input, Skeleton } from '@/shared/ui/input'
import { Dialog, DialogContent, DialogFooter, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Tooltip } from '@/shared/ui/overlays'

const VIRTUALIZE_AFTER = 150
const ROW_HEIGHT = 48

export function WatchlistPanel() {
  const { data: lists, isLoading } = useWatchlists()
  const activeId = useWorkspace((s) => s.activeWatchlistId)
  const setActive = useWorkspace((s) => s.setActiveWatchlist)
  const active = lists?.find((l) => l.id === activeId) ?? lists?.[0]
  const [dialog, setDialog] = useState<{ mode: 'create' | 'rename'; name: string } | null>(null)
  const create = useCreateWatchlist()
  const rename = useRenameWatchlist()
  const remove = useDeleteWatchlist()

  useEffect(() => {
    if (lists?.length && !lists.some((l) => l.id === activeId)) setActive(lists[0].id)
  }, [lists, activeId, setActive])

  const submit = () => {
    if (!dialog?.name.trim()) return
    if (dialog.mode === 'create') create.mutate({ name: dialog.name.trim() }, { onSuccess: (wl) => setActive(wl.id) })
    else if (active) rename.mutate({ id: active.id, name: dialog.name.trim() })
    setDialog(null)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 px-2 pt-2.5 pb-2 sm:px-3">
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {lists?.map((l) => (
            <button
              key={l.id}
              onClick={() => setActive(l.id)}
              className={cn(
                'relative h-7 shrink-0 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                l.id === active?.id ? 'text-foreground' : 'text-muted hover:text-foreground',
              )}
            >
              {l.id === active?.id && (
                <motion.span layoutId="wl-tab" className="absolute inset-0 rounded-sm border border-border bg-surface-2" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />
              )}
              <span className="relative">{l.name}</span>
            </button>
          ))}
        </div>
        <Tooltip content="New watchlist">
          <Button variant="ghost" size="icon-sm" onClick={() => setDialog({ mode: 'create', name: '' })}>
            <Plus />
          </Button>
        </Tooltip>
        {active && (
          <Menu>
            <MenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Watchlist options">
                <MoreHorizontal />
              </Button>
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem onSelect={() => setDialog({ mode: 'rename', name: active.name })}>
                <Pencil /> Rename
              </MenuItem>
              <MenuItem onSelect={() => useWorkspace.getState().setSearchOpen(true)}>
                <Plus /> Add symbols
              </MenuItem>
              <MenuSeparator />
              <MenuItem danger onSelect={() => remove.mutate(active.id)}>
                <Trash2 /> Delete list
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </div>

      <div className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-border px-3 pb-2 text-[11px] font-medium text-subtle sm:px-4">
        <span>Symbol</span>
        <span className="w-[86px] text-right">Last</span>
        <span className="w-[58px] text-right">Chg%</span>
      </div>

      {isLoading ? (
        <div className="space-y-1.5 p-2 sm:p-3">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </div>
      ) : active ? (
        <WatchlistBody key={active.id} listId={active.id} items={active.items} />
      ) : null}

      <Dialog open={Boolean(dialog)} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title={dialog?.mode === 'create' ? 'New watchlist' : 'Rename watchlist'} className="sm:w-[min(400px,calc(100vw-2rem))]">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="px-5 py-4 sm:px-6 sm:py-5">
              <Input autoFocus value={dialog?.name ?? ''} onChange={(e) => setDialog((d) => (d ? { ...d, name: e.target.value } : d))} placeholder="e.g. Breakouts" />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                {dialog?.mode === 'create' ? 'Create' : 'Save'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function WatchlistBody({ listId, items }: { listId: number; items: WatchlistItem[] }) {
  const symbols = useMemo(() => items.map((i) => i.symbol), [items])
  const quotes = useQuotes(symbols)
  const reorder = useReorderItems()
  const removeItem = useRemoveFromWatchlist()
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

  if (!items.length) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <div className="flex size-11 items-center justify-center rounded-md border border-border bg-surface-2">
          <Plus className="size-5 text-muted" />
        </div>
        <p className="text-sm text-muted">This list is empty</p>
        <Button size="sm" onClick={() => useWorkspace.getState().setSearchOpen(true)}>
          Add symbols
        </Button>
      </div>
    )
  }

  const onRemove = (itemId: number) => removeItem.mutate({ id: listId, itemId })

  if (items.length > VIRTUALIZE_AFTER) {
    return <VirtualRows items={items} quotes={quotes} onRemove={onRemove} />
  }

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    const from = items.findIndex((i) => i.id === e.active.id)
    const to = items.findIndex((i) => i.id === e.over!.id)
    reorder.mutate({ id: listId, ids: arrayMove(items, from, to).map((i) => i.id) })
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto py-1">
      <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={onDragEnd}>
        <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          {items.map((item) => (
            <SortableRow key={item.id} item={item} quote={quotes[item.symbol]} onRemove={() => onRemove(item.id)} />
          ))}
        </SortableContext>
      </DndContext>
    </div>
  )
}

function SortableRow({ item, quote, onRemove }: { item: WatchlistItem; quote?: Quote; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 10 : undefined, height: ROW_HEIGHT }}
      className={cn('relative', isDragging && 'rounded-sm bg-elevated shadow-float ring-1 ring-accent/40')}
    >
      <Row
        symbol={item.symbol}
        quote={quote}
        onRemove={onRemove}
        handle={
          <span {...attributes} {...listeners}>
            <GripVertical className="size-3.5" />
          </span>
        }
      />
    </div>
  )
}

function VirtualRows({ items, quotes, onRemove }: { items: WatchlistItem[]; quotes: Record<string, Quote>; onRemove: (id: number) => void }) {
  const parentRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({ count: items.length, getScrollElement: () => parentRef.current, estimateSize: () => ROW_HEIGHT, overscan: 12 })
  return (
    <div ref={parentRef} className="min-h-0 flex-1 overflow-y-auto">
      <div style={{ height: virtualizer.getTotalSize() }} className="relative">
        {virtualizer.getVirtualItems().map((v) => {
          const item = items[v.index]
          return (
            <div key={item.id} className="absolute inset-x-0" style={{ top: v.start, height: ROW_HEIGHT }}>
              <Row symbol={item.symbol} quote={quotes[item.symbol]} onRemove={() => onRemove(item.id)} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

const Row = memo(function Row({ symbol, quote, onRemove, handle }: { symbol: string; quote?: Quote; onRemove: () => void; handle?: React.ReactNode }) {
  const current = useWorkspace((s) => s.symbol === symbol)
  const setSymbol = useWorkspace((s) => s.setSymbol)
  const flash = usePriceFlash(quote?.last)
  const pct = quote?.changePct ?? null

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => setSymbol(symbol)}
      onKeyDown={(e) => e.key === 'Enter' && setSymbol(symbol)}
      className={cn(
        'group relative mx-1.5 grid h-full cursor-pointer grid-cols-[1fr_auto_auto] items-center gap-3 rounded-sm pr-2.5 pl-2 transition-colors duration-150',
        current ? 'bg-accent/[0.09]' : 'hover:bg-surface-2',
      )}
    >
      {current && <motion.span layoutId="wl-current" className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-accent" />}
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="-mr-1 flex w-3 cursor-grab text-subtle opacity-0 transition-opacity group-hover:opacity-100 active:cursor-grabbing">{handle}</span>
        <SymbolAvatar symbol={symbol} size="sm" />
        <div className="min-w-0">
          <div className="truncate text-[13px] leading-tight font-medium">{displaySymbol(symbol)}</div>
          <div className="truncate text-[10px] leading-tight text-subtle">{marketLabel(symbol)}</div>
        </div>
      </div>
      <span
        key={flash.key}
        className={cn(
          'tabular w-[86px] rounded-sm px-1 text-right text-[13px]',
          flash.dir > 0 && 'animate-flash-up',
          flash.dir < 0 && 'animate-flash-down',
        )}
      >
        {quote ? formatPrice(quote.last) : <span className="skeleton ml-auto inline-block h-3 w-14 rounded" />}
      </span>
      <div className="relative flex w-[58px] justify-end">
        <span
          className={cn(
            'tabular rounded-sm px-1.5 py-0.5 text-[11.5px] font-medium transition-opacity group-hover:opacity-0',
            pct === null ? 'text-subtle' : pct >= 0 ? 'bg-up/12 text-up' : 'bg-down/12 text-down',
          )}
        >
          {formatPct(pct)}
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
          aria-label={`Remove ${symbol}`}
          data-dense
          className="absolute inset-y-0 right-0 flex items-center rounded-sm px-1.5 text-subtle opacity-0 transition-opacity hover:text-down group-hover:opacity-100 focus-visible:opacity-100"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  )
})

function usePriceFlash(price: number | undefined) {
  const prev = useRef(price)
  const [state, setState] = useState({ key: 0, dir: 0 })
  useEffect(() => {
    if (price !== undefined && prev.current !== undefined && price !== prev.current) {
      setState((s) => ({ key: s.key + 1, dir: price > prev.current! ? 1 : -1 }))
    }
    prev.current = price
  }, [price])
  return state
}
