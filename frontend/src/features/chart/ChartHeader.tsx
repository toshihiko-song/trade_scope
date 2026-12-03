import NumberFlow from '@number-flow/react'
import { BarChart3, Bell, CandlestickChart, LineChart, Search, Sigma, Star } from 'lucide-react'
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
  const prevPrice = useRef<number | null>(null)
  const direction = price !== null && prevPrice.current !== null ? Math.sign(price - prevPrice.current) : 0
  useEffect(() => {
    prevPrice.current = price
  }, [price])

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

  return (
    <div className="@container flex h-14 shrink-0 items-center gap-3 border-b border-border px-4">
      <button
        onClick={() => setSearchOpen(true)}
        className="group flex items-center gap-3 rounded-lg py-1.5 pr-2.5 pl-1.5 transition-colors hover:bg-surface-2"
      >
        <SymbolAvatar symbol={symbol} />
        <div className="text-left">
          <motion.div key={symbol} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-2 leading-none">
            <span className="text-[15px] font-semibold tracking-tight">{displaySymbol(symbol)}</span>
            <Badge>{marketLabel(symbol)}</Badge>
          </motion.div>
          <div className="mt-1 text-[11px] leading-none text-subtle">
            {base}
            {quoteCcy ? ` / ${quoteCcy}` : ''}
          </div>
        </div>
        <Search className="size-3.5 text-subtle opacity-0 transition-opacity group-hover:opacity-100" />
      </button>

      <div className="flex items-baseline gap-2.5">
        <span
          className={cn(
            'tabular text-lg font-semibold transition-colors duration-500',
            direction > 0 && 'text-up',
            direction < 0 && 'text-down',
          )}
        >
          {price !== null ? (
            <NumberFlow value={price} format={{ minimumFractionDigits: precision, maximumFractionDigits: precision }} />
          ) : (
            <span className="skeleton inline-block h-5 w-24 rounded" />
          )}
        </span>
        {changePct !== null && (
          <span className={cn('tabular text-xs font-medium', changePct >= 0 ? 'text-up' : 'text-down')}>{formatPct(changePct)}</span>
        )}
      </div>

      <div className="mx-2 h-6 w-px bg-border" />

      {/* Timeframes */}
      <div className="flex items-center rounded-lg bg-surface-2/60 p-0.5">
        {ALL_TIMEFRAMES.map((tf) => {
          const enabled = available.has(tf)
          return (
            <button
              key={tf}
              disabled={!enabled}
              onClick={() => setTimeframe(tf as Timeframe)}
              className={cn(
                'relative h-7 min-w-9 rounded-md px-2 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-25',
                tf === timeframe ? 'text-foreground' : 'text-muted hover:text-foreground',
              )}
            >
              {tf === timeframe && (
                <motion.span
                  layoutId="tf-pill"
                  className="absolute inset-0 rounded-md bg-elevated shadow-sm ring-1 ring-border-strong"
                  transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                />
              )}
              <span className="relative">{TF_LABEL[tf]}</span>
            </button>
          )
        })}
      </div>

      <Menu>
        <Tooltip content="Chart type">
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="size-8">
              <CurrentType />
            </Button>
          </MenuTrigger>
        </Tooltip>
        <MenuContent align="start">
          <MenuLabel>Chart type</MenuLabel>
          {CHART_TYPES.map((t) => (
            <MenuItem key={t.value} onSelect={() => setChartType(t.value)} className={cn(t.value === chartType && 'text-accent')}>
              <t.icon />
              {t.label}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>

      <Button variant="ghost" size="sm" onClick={() => setIndicatorsOpen(true)}>
        <Sigma /> <span className="hidden @min-[860px]:inline">Indicators</span>
      </Button>

      <div className="flex-1" />

      <AddToWatchlist symbol={symbol} />
      <Tooltip content="Create alert" shortcut="Alt+A">
        <Button
          variant="secondary"
          size="sm"
          onClick={openAlert}
        >
          <Bell /> Alert
        </Button>
      </Tooltip>
      <button
        onClick={() => setSearchOpen(true)}
        className="hidden shrink-0 items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-[12px] text-subtle transition-colors hover:border-border-strong hover:text-muted @min-[1300px]:flex"
      >
        <Search className="size-3.5" />
        Search
        <Kbd>⌘K</Kbd>
      </button>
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

export function SymbolAvatar({ symbol, size = 'md' }: { symbol: string; size?: 'sm' | 'md' }) {
  const { prefix, base } = splitSymbol(symbol)
  const hue = [...base].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7)
  return (
    <span
      className={cn(
        'relative flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-1 ring-white/10',
        size === 'md' ? 'size-8 text-[11px]' : 'size-6 text-[9px]',
      )}
      style={{ background: `linear-gradient(135deg, oklch(0.62 0.15 ${hue}), oklch(0.48 0.14 ${(hue + 50) % 360}))` }}
    >
      {base.replace(/[^A-Z0-9]/gi, '').slice(0, size === 'md' ? 3 : 2)}
      {prefix !== 'US' && prefix !== 'PSE' && size === 'md' && (
        <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-accent ring-2 ring-background" />
      )}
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
          <Button variant="ghost" size="icon-sm" className="size-8">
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
              <span className="ml-auto text-[11px] text-subtle">{l.items.length}</span>
            </MenuItem>
          )
        })}
        {lists.length === 0 && <div className="px-2.5 py-2 text-xs text-muted">No watchlists yet</div>}
      </MenuContent>
    </Menu>
  )
}
