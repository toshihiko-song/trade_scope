import NumberFlow from '@number-flow/react'
import { BarChart3, Bell, CandlestickChart, ChevronDown, LineChart, Search, Sigma, Star } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { useAlertDialog } from '@/features/alerts/dialogStore'
import { TF_LABEL } from '@/features/chart/period'
import { ALL_TIMEFRAMES, useQuotes, useTimeframes } from '@/features/market/api'
import { useAddToWatchlist, useWatchlists } from '@/features/watchlists/api'
import { type ChartType, useWorkspace } from '@/features/workspace/store'
import { displaySymbol, formatPct, pricePrecision, marketLabel, splitSymbol } from '@/shared/lib/format'
import { realtime } from '@/shared/lib/realtime'
import type { Timeframe } from '@/shared/lib/types'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Badge, Kbd } from '@/shared/ui/input'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger, Tooltip } from '@/shared/ui/overlays'

const CHART_TYPES: { value: ChartType; label: string; icon: typeof CandlestickChart }[] = [
  { value: 'candle_solid', label: 'Candles', icon: CandlestickChart },
  { value: 'candle_stroke', label: 'Hollow candles', icon: CandlestickChart },
  { value: 'ohlc', label: 'Bars', icon: BarChart3 },
  { value: 'area', label: 'Area', icon: LineChart },
]

export function ChartHeader() {
  const symbol = useWorkspace((s) => s.symbol)
  const timeframe = useWorkspace((s) => s.timeframe)
  const chartType = useWorkspace((s) => s.chartType)
  const { setTimeframe, setChartType, setSearchOpen, setIndicatorsOpen } = useWorkspace.getState()
  const showAlert = useAlertDialog((s) => s.show)
  const { data: tfs } = useTimeframes(symbol)
  const available = new Set(tfs ?? ALL_TIMEFRAMES)
  const quote = useQuotes([symbol])[symbol]
  const live = useLivePrice(symbol, timeframe)
  const price = live ?? quote?.last ?? null
  const precision = price !== null ? pricePrecision(symbol, [price]) : 2
  // The headline price carries the session's direction — the same one the percentage beside it
  // states. A red price next to a green percentage reads as a fault, so the two never disagree;
  // the tick itself is already shown on the chart's last-price tag and in the watchlist rows.

  const openAlert = () =>
    showAlert({ kind: 'price', symbol, timeframe: '1m', value: price ?? undefined, operator: 'crossing', name: `${displaySymbol(symbol)} alert` })
  const openAlertRef = useRef(openAlert)
  useLayoutEffect(() => {
    openAlertRef.current = openAlert
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.code === 'KeyA') {
        e.preventDefault()
        openAlertRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Snap to a supported timeframe when the market changes (e.g. PSE is daily only).
  useEffect(() => {
    if (tfs && !tfs.includes(timeframe)) setTimeframe(tfs.includes('1d') ? '1d' : tfs[0])
  }, [tfs, timeframe, setTimeframe])

  const { base, quote: quoteCcy } = splitSymbol(symbol)
  const changePct = quote?.changePct ?? null
  const CurrentType = CHART_TYPES.find((t) => t.value === chartType)?.icon ?? CandlestickChart

  const timeframes = (
    <div className="no-scrollbar flex items-center gap-0.5 overflow-x-auto rounded-md bg-surface-2/60 p-0.5">
      {ALL_TIMEFRAMES.map((tf) => {
        const enabled = available.has(tf)
        return (
          <button
            key={tf}
            disabled={!enabled}
            onClick={() => setTimeframe(tf as Timeframe)}
            aria-pressed={tf === timeframe}
            data-dense
            className={cn(
              'relative h-7 min-w-9 shrink-0 rounded-sm px-2 text-[12px] font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-25',
              tf === timeframe ? 'text-foreground' : 'text-muted hover:text-foreground',
            )}
          >
            {tf === timeframe && (
              <motion.span
                layoutId="tf-pill"
                className="absolute inset-0 rounded-sm border border-border-strong bg-elevated"
                transition={{ type: 'spring', stiffness: 520, damping: 40 }}
              />
            )}
            <span className="relative">{TF_LABEL[tf]}</span>
          </button>
        )
      })}
    </div>
  )

  const chartTypeMenu = (
    <Menu>
      <Tooltip content="Chart type">
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="size-8" aria-label="Chart type" data-dense>
            <CurrentType />
          </Button>
        </MenuTrigger>
      </Tooltip>
      <MenuContent align="start">
        <MenuLabel>Chart type</MenuLabel>
        {CHART_TYPES.map((t) => (
          <MenuItem key={t.value} onSelect={() => setChartType(t.value)} className={cn(t.value === chartType && 'text-accent [&_svg]:text-accent')}>
            <t.icon />
            {t.label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )

  return (
    <div className="@container shrink-0 border-b border-border">
      {/* Row one: what is being looked at, and what it costs. */}
      <div className="flex h-12 items-center gap-2 px-2 md:h-14 md:gap-3 md:px-3">
        <button
          onClick={() => setSearchOpen(true)}
          className="group step flex shrink-0 items-center gap-2.5 rounded-md py-1 pr-1.5 pl-1 hover:bg-surface-2"
          aria-label={`${displaySymbol(symbol)} — change symbol`}
        >
          <SymbolAvatar symbol={symbol} />
          <span className="text-left">
            <motion.span key={symbol} initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-2 leading-none">
              <span className="max-w-36 truncate text-[15px] font-semibold">{displaySymbol(symbol)}</span>
              <Badge className="hidden @min-[560px]:inline-flex">{marketLabel(symbol)}</Badge>
            </motion.span>
            <span className="mt-1 block max-w-36 truncate text-[11px] leading-none text-subtle">
              {base}
              {quoteCcy ? ` / ${quoteCcy}` : ''}
            </span>
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-subtle transition-opacity md:opacity-0 md:group-hover:opacity-100" />
        </button>

        <div className="flex shrink-0 items-baseline gap-2">
          <span
            className={cn(
              'tabular text-[17px] font-semibold transition-colors duration-300 md:text-lg',
              changePct === null ? 'text-foreground' : changePct >= 0 ? 'text-up' : 'text-down',
            )}
          >
            {price !== null ? (
              <NumberFlow value={price} format={{ minimumFractionDigits: precision, maximumFractionDigits: precision }} />
            ) : (
              <span className="skeleton inline-block h-4 w-20 rounded-sm align-middle" />
            )}
          </span>
          {changePct !== null && (
            <span className={cn('tabular text-[12px] font-medium', changePct >= 0 ? 'text-up' : 'text-down')}>{formatPct(changePct)}</span>
          )}
        </div>

        <div className="mx-1 hidden h-6 w-px shrink-0 bg-border md:block" />

        {/* The timeframe strip is the one thing allowed to shrink and scroll: the actions on
            either side of it must stay reachable at every width. */}
        <div className="hidden min-w-0 md:block">{timeframes}</div>
        <div className="hidden shrink-0 md:block">{chartTypeMenu}</div>

        <Button variant="ghost" size="sm" onClick={() => setIndicatorsOpen(true)} className="hidden shrink-0 md:inline-flex">
          <Sigma /> <span className="hidden @min-[1000px]:inline">Indicators</span>
        </Button>

        <div className="flex-1" />

        <AddToWatchlist symbol={symbol} />
        <Tooltip content="Create alert" shortcut="Alt+A">
          <Button variant="secondary" size="sm" onClick={openAlert} aria-label="Create alert" className="shrink-0">
            <Bell /> <span className="hidden @min-[460px]:inline">Alert</span>
          </Button>
        </Tooltip>
        <button
          onClick={() => setSearchOpen(true)}
          data-dense
          className="step hidden shrink-0 items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-[12px] text-subtle hover:border-border-strong hover:text-muted @min-[1320px]:flex"
        >
          <Search className="size-3.5" />
          Search
          <Kbd>⌘K</Kbd>
        </button>
      </div>

      {/* Row two, phone only: the timeframe strip gets its own line rather than being squeezed. */}
      <div className="flex h-10 items-center gap-1.5 border-t border-border px-2 md:hidden">
        <div className="min-w-0 flex-1">{timeframes}</div>
        {chartTypeMenu}
        <Button variant="ghost" size="icon-sm" className="size-8" onClick={() => setIndicatorsOpen(true)} aria-label="Indicators" data-dense>
          <Sigma />
        </Button>
      </div>
    </div>
  )
}

function useLivePrice(symbol: string, timeframe: string): number | null {
  const [price, setPrice] = useState<number | null>(null)
  useEffect(() => {
    setPrice(null)
    return realtime.subscribeBars(symbol, timeframe, (bar) => setPrice(bar.close))
  }, [symbol, timeframe])
  return price
}

/**
 * The symbol's monogram. Neutral by design: a ticker tile that invents a colour per symbol
 * competes with the only colours that mean anything here — up, down and the accent.
 */
export function SymbolAvatar({ symbol, size = 'md' }: { symbol: string; size?: 'sm' | 'md' }) {
  const { base } = splitSymbol(symbol)
  const letters = base.replace(/[^A-Z0-9]/gi, '').slice(0, size === 'md' ? 3 : 2)
  return (
    <span
      aria-hidden
      className={cn(
        'tabular flex shrink-0 items-center justify-center rounded-sm border border-border-strong bg-surface-2 font-semibold text-muted',
        size === 'md' ? 'size-8 text-[10.5px]' : 'size-6 text-[9px]',
      )}
    >
      {letters}
    </span>
  )
}

function AddToWatchlist({ symbol }: { symbol: string }) {
  const { data: lists = [] } = useWatchlists()
  const add = useAddToWatchlist()
  const inAny = lists.some((l) => l.items.some((i) => i.symbol === symbol))
  return (
    <Menu>
      <Tooltip content="Add to watchlist">
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="size-8" aria-label="Add to watchlist" data-dense>
            <Star className={cn(inAny && 'fill-warn text-warn')} />
          </Button>
        </MenuTrigger>
      </Tooltip>
      <MenuContent align="end">
        <MenuLabel>Add to watchlist</MenuLabel>
        {lists.map((l) => {
          const has = l.items.some((i) => i.symbol === symbol)
          return (
            <MenuItem key={l.id} disabled={has} onSelect={() => add.mutate({ id: l.id, symbol })}>
              <Star className={cn(has && 'fill-warn text-warn')} />
              {l.name}
              <span className="ml-auto font-mono text-[11px] text-subtle">{l.items.length}</span>
            </MenuItem>
          )
        })}
        {lists.length === 0 && <div className="px-2.5 py-2 text-[12.5px] text-muted">No watchlists yet</div>}
      </MenuContent>
    </Menu>
  )
}
