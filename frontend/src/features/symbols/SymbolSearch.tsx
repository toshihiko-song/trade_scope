import { Command } from 'cmdk'
import { Bell, Code2, History, Loader2, Moon, Plus, Search, Settings, Sigma, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'

import { SymbolAvatar } from '@/features/chart/ChartHeader'
import { useSymbolSearch } from '@/features/market/api'
import { useAddToWatchlist, useWatchlists } from '@/features/watchlists/api'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol, splitSymbol } from '@/shared/lib/format'
import type { SymbolInfo } from '@/shared/lib/types'
import { Badge, Kbd } from '@/shared/ui/input'
import { Dialog, DialogContent, Tooltip } from '@/shared/ui/overlays'

const RECENT_KEY = 'tradescope.recent'

function loadRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}

function pushRecent(symbol: string) {
  const next = [symbol, ...loadRecent().filter((s) => s !== symbol)].slice(0, 8)
  localStorage.setItem(RECENT_KEY, JSON.stringify(next))
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function SymbolSearch() {
  const open = useWorkspace((s) => s.searchOpen)
  const { setSearchOpen, setSymbol, setSettingsOpen, setIndicatorsOpen, toggleTheme, openEditor, toggleSidePanel } = useWorkspace.getState()
  const theme = useWorkspace((s) => s.theme)
  const [query, setQuery] = useState('')
  const debounced = useDebounced(query, 220)
  const { data: results = [], isFetching } = useSymbolSearch(debounced)
  const activeWatchlistId = useWorkspace((s) => s.activeWatchlistId)
  const { data: lists = [] } = useWatchlists()
  const activeList = lists.find((l) => l.id === activeWatchlistId) ?? lists[0]
  const add = useAddToWatchlist()
  const recent = open ? loadRecent() : []

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen(!useWorkspace.getState().searchOpen)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setSearchOpen])

  // On open, start from whatever was typed on the chart; on close, clear.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setQuery(open ? useWorkspace.getState().searchSeed : '')
  }

  const choose = (symbol: string) => {
    pushRecent(symbol)
    setSymbol(symbol)
    setSearchOpen(false)
  }
  const run = (fn: () => void) => {
    setSearchOpen(false)
    fn()
  }

  // A group holding an exact ticker match ("aapl" → AAPL, "jfc" → JFC) is listed first.
  const q = debounced.trim().toUpperCase()
  const exact = (r: SymbolInfo) => splitSymbol(r.symbol).base.toUpperCase() === q
  const groups: [string, SymbolInfo[]][] = (
    [
      ['Crypto', results.filter((r) => r.market === 'crypto')],
      ['US stocks', results.filter((r) => r.exchange !== 'PSE' && r.market === 'stock')],
      ['Philippine stocks', results.filter((r) => r.exchange === 'PSE')],
    ] as [string, SymbolInfo[]][]
  ).sort(([, a], [, b]) => Number(b.some(exact)) - Number(a.some(exact)))

  return (
    <Dialog open={open} onOpenChange={setSearchOpen}>
      <DialogContent title="Search" hideClose className="sm:top-[18%] sm:w-[min(640px,calc(100vw-2rem))] sm:translate-y-0 p-0 [&>div:first-child]:hidden">
        <Command shouldFilter={false} loop className="flex flex-col">
          <div className="flex items-center gap-3 border-b border-border px-4">
            {isFetching ? <Loader2 className="size-4 animate-spin text-accent" /> : <Search className="size-4 text-subtle" />}
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="Search symbols — BTC, AAPL, JFC, binance:eth…"
              className="h-14 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-subtle"
            />
            <Kbd className="hidden sm:inline-flex">Esc</Kbd>
          </div>
          <Command.List className="max-h-[min(460px,60dvh)] overflow-y-auto overscroll-contain p-2">
            {query.trim() === '' ? (
              <>
                {recent.length > 0 && (
                  <Group heading="Recent">
                    {recent.map((s) => (
                      <Command.Item key={s} value={`recent-${s}`} onSelect={() => choose(s)} className={itemClass}>
                        <History className="size-4 text-subtle" />
                        <span className="font-medium">{displaySymbol(s)}</span>
                        <span className="ml-auto text-[11px] text-subtle">{s.split(':')[0]}</span>
                      </Command.Item>
                    ))}
                  </Group>
                )}
                <Group heading="Commands">
                  <CommandItem icon={<Sigma />} label="Add indicator" onSelect={() => run(() => setIndicatorsOpen(true))} />
                  <CommandItem icon={<Code2 />} label="New script" onSelect={() => run(() => openEditor(null))} />
                  <CommandItem icon={<Bell />} label="Show alerts" onSelect={() => run(() => toggleSidePanel('alerts'))} />
                  <CommandItem icon={theme === 'dark' ? <Sun /> : <Moon />} label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onSelect={() => run(toggleTheme)} />
                  <CommandItem icon={<Settings />} label="Settings" onSelect={() => run(() => setSettingsOpen(true))} />
                </Group>
              </>
            ) : (
              <>
                {!isFetching && results.length === 0 && debounced === query && (
                  <div className="py-12 text-center text-sm text-muted">No symbols match “{query}”.</div>
                )}
                {groups.map(([heading, items]) =>
                  items.length ? (
                    <Group key={heading} heading={heading}>
                      {items.map((r) => (
                        <Command.Item key={r.symbol} value={r.symbol} onSelect={() => choose(r.symbol)} className={itemClass}>
                          <SymbolAvatar symbol={r.symbol} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-medium">{displaySymbol(r.symbol)}</span>
                              <Badge tone={r.kind === 'perp' ? 'accent' : 'neutral'} className="capitalize">{r.kind}</Badge>
                            </div>
                            <div className="truncate text-[11px] text-subtle">{r.name}</div>
                          </div>
                          <span className="text-[11px] text-subtle">{r.exchange}</span>
                          {activeList && (
                            <Tooltip content={`Add to ${activeList.name}`}>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  add.mutate({ id: activeList.id, symbol: r.symbol })
                                }}
                                className="step rounded-sm p-1.5 text-subtle hover:bg-elevated hover:text-foreground"
                                aria-label={`Add ${r.symbol} to watchlist`}
                              >
                                <Plus className="size-4" />
                              </button>
                            </Tooltip>
                          )}
                        </Command.Item>
                      ))}
                    </Group>
                  ) : null,
                )}
              </>
            )}
          </Command.List>
          <div className="hidden items-center gap-4 border-t border-border px-4 py-2.5 text-[11px] text-subtle sm:flex">
            <span className="flex items-center gap-1">
              <Kbd>↵</Kbd> open chart
            </span>
            <span className="flex items-center gap-1">
              <Kbd>+</Kbd> add to watchlist
            </span>
            <span className="ml-auto">Prefix with an exchange: <span className="font-mono">binance:sol</span></span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

const itemClass =
  'flex cursor-pointer items-center gap-3 rounded-sm px-3 py-2.5 text-[13.5px] transition-colors duration-100 data-[selected=true]:bg-surface-2 [&_svg]:shrink-0'

function Group({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <Command.Group
      heading={heading}
      className="mb-1 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-subtle"
    >
      {children}
    </Command.Group>
  )
}

function CommandItem({ icon, label, onSelect }: { icon: React.ReactNode; label: string; onSelect: () => void }) {
  return (
    <Command.Item value={label} onSelect={onSelect} className={`${itemClass} [&_svg]:size-4 [&_svg]:text-muted`}>
      {icon}
      {label}
    </Command.Item>
  )
}
