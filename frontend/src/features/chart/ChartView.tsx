import { type Chart, dispose, init, type Point } from 'klinecharts'
import { ArrowDownRight, ArrowUpRight, Bell, ChevronsRight, Copy, Lock, Minus, RotateCcw, RotateCw, Slash, Trash2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState, useLayoutEffect } from 'react'
import { toast } from 'sonner'

import { useAlertDialog } from '@/features/alerts/dialogStore'
import { toKLine, toPeriod, toTimeframe } from '@/features/chart/period'
import { chartNeedsReset, resetChartView } from '@/features/chart/resetView'
import { chartStyles } from '@/features/chart/theme'
import { DrawingStyleBar } from '@/features/drawings/DrawingStyleBar'
import { DrawingToolbar } from '@/features/drawings/DrawingToolbar'
import { registerCustomOverlays, setSnapChart } from '@/features/drawings/overlays'
import { ALERTABLE, ALL_TOOLS, ERASER } from '@/features/drawings/tools'
import { type DrawingMenuState, useDrawings, withSuppressedRemovals } from '@/features/drawings/useDrawings'
import { registerPineIndicator } from '@/features/indicators/pineIndicator'
import { StudyLegend } from '@/features/indicators/StudyLegend'
import { type LoadedRange, useStudies } from '@/features/indicators/useStudies'
import { fetchBars } from '@/features/market/api'
import { usePaperLines } from '@/features/paper/chartLines'
import { useTicket } from '@/features/paper/ticketStore'
import type { OrderSide } from '@/features/paper/types'
import { useWorkspace } from '@/features/workspace/store'
import { formatPrice, pricePrecision } from '@/shared/lib/format'
import { realtime } from '@/shared/lib/realtime'
import type { Bar, Timeframe } from '@/shared/lib/types'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { cn } from '@/shared/lib/utils'
import { Dialog, DialogContent, DialogFooter, Tooltip } from '@/shared/ui/overlays'

const PAGE = 800
const VOLUME_PANE = 'pane_volume'

interface ChartMenu {
  x: number
  y: number
  price: number
  timestamp?: number
}

export function ChartView() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [chart, setChart] = useState<Chart | null>(null)
  const symbol = useWorkspace((s) => s.symbol)
  const timeframe = useWorkspace((s) => s.timeframe)
  const chartType = useWorkspace((s) => s.chartType)
  const theme = useWorkspace((s) => s.theme)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const desired = useRef({ symbol, timeframe })
  useLayoutEffect(() => {
    desired.current = { symbol, timeframe }
  })
  const prefetched = useRef<{ key: string; bars: Bar[] } | null>(null)
  const [loaded, setLoaded] = useState<LoadedRange | null>(null)
  const liveUnsub = useRef<(() => void) | null>(null)

  const [drawingMenu, setDrawingMenu] = useState<DrawingMenuState | null>(null)
  const [chartMenu, setChartMenu] = useState<ChartMenu | null>(null)
  const [textEdit, setTextEdit] = useState<{ id: string; text: string } | null>(null)
  const overlayMenuAt = useRef(0)
  const showAlert = useAlertDialog((s) => s.show)

  // ---- chart lifecycle --------------------------------------------------------------------
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    registerCustomOverlays()
    registerPineIndicator()
    const { theme: th, chartType: ct } = useWorkspace.getState()
    const c = init(el, {
      styles: chartStyles(th, ct),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      locale: 'en-US',
    })
    if (!c) return
    c.setOffsetRightDistance(64)
    c.createIndicator({ name: 'VOL', paneId: VOLUME_PANE, calcParams: [] })
    c.setPaneOptions({ id: VOLUME_PANE, height: 72, minHeight: 40 })
    c.setDataLoader({
      getBars: async ({ type, timestamp, symbol: sym, period, callback }) => {
        const tf = toTimeframe(period)
        const want = desired.current
        if (sym.ticker !== want.symbol || tf !== want.timeframe) return // stale request; a fresh one follows
        try {
          if (type === 'init') {
            const key = `${sym.ticker}|${tf}`
            const cached = prefetched.current?.key === key ? prefetched.current.bars : null
            const bars = cached ?? (await fetchBars(sym.ticker, tf, null, PAGE))
            prefetched.current = null
            callback(bars.map(toKLine), { forward: bars.length >= PAGE / 2, backward: false })
            if (bars.length) setLoaded({ key, oldest: bars[0].time })
            setStatus('ready')
          } else if (type === 'forward') {
            const bars = await fetchBars(sym.ticker, tf, timestamp, PAGE)
            callback(bars.map(toKLine), { forward: bars.length >= PAGE / 2 })
            if (bars.length) {
              const key = `${sym.ticker}|${tf}`
              const oldest = bars[0].time
              setLoaded((prev) => (prev?.key === key && prev.oldest <= oldest ? prev : { key, oldest }))
            }
          } else {
            callback([], { backward: false })
          }
        } catch (e) {
          callback([], false)
          if (type === 'init') {
            setError((e as Error).message)
            setStatus('error')
          }
        }
      },
      subscribeBar: ({ symbol: sym, period, callback }) => {
        liveUnsub.current?.()
        liveUnsub.current = realtime.subscribeBars(sym.ticker, toTimeframe(period), (b) => callback(toKLine(b)))
      },
      unsubscribeBar: () => {
        liveUnsub.current?.()
        liveUnsub.current = null
      },
    })
    setChart(c)
    setSnapChart(c)
    const ro = new ResizeObserver(() => c.resize())
    ro.observe(el)
    return () => {
      ro.disconnect()
      liveUnsub.current?.()
      withSuppressedRemovals(() => dispose(el))
      setSnapChart(null)
      setChart(null)
    }
  }, [])

  // ---- symbol / timeframe ------------------------------------------------------------------
  useEffect(() => {
    if (!chart) return
    let cancelled = false
    setStatus('loading')
    setError(null)
    const key = `${symbol}|${timeframe}`
    fetchBars(symbol, timeframe, null, PAGE)
      .then((bars) => {
        if (cancelled) return
        prefetched.current = { key, bars }
        const precision = pricePrecision(symbol, bars.map((b) => b.close))
        const current = chart.getSymbol()
        const period = chart.getPeriod()
        const target = toPeriod(timeframe as Timeframe)
        const symbolChanged = current?.ticker !== symbol || current?.pricePrecision !== precision
        const periodChanged = period?.type !== target.type || period?.span !== target.span
        if (symbolChanged) chart.setSymbol({ ticker: symbol, pricePrecision: precision, volumePrecision: 2 })
        if (periodChanged) chart.setPeriod(target)
        if (!symbolChanged && !periodChanged) chart.resetData()
      })
      .catch((e: Error) => {
        if (cancelled) return
        setError(e.message)
        setStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [chart, symbol, timeframe, reloadKey])

  // ---- styles -----------------------------------------------------------------------------
  useEffect(() => {
    chart?.setStyles(chartStyles(theme, chartType))
  }, [chart, theme, chartType])

  // ---- drawings & studies -----------------------------------------------------------------
  const drawings = useDrawings({
    chart,
    symbol,
    onContextMenu: (m) => {
      overlayMenuAt.current = Date.now()
      setChartMenu(null)
      setDrawingMenu(m)
    },
    onTextRequest: (id, text) => setTextEdit({ id, text }),
  })
  const activeTool = useWorkspace((s) => s.drawingTool)
  useEffect(() => {
    if (!chart) return
    // The store is the single source of truth: selecting a tool anywhere (toolbar, context
    // menu, command palette) starts it; switching tools cancels an unfinished drawing.
    drawings.cancelUnfinished()
    if (activeTool) drawings.startTool(activeTool)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool, chart])

  const studies = useStudies(chart, symbol, timeframe, loaded)
  usePaperLines(chart, symbol)

  // ---- context menu on empty chart area ----------------------------------------------------
  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      if (!chart || Date.now() - overlayMenuAt.current < 250) return
      const main = chart.getDom('candle_pane', 'main')
      if (!main) return
      const rect = main.getBoundingClientRect()
      if (e.clientY < rect.top || e.clientY > rect.bottom || e.clientX > rect.right) return
      // Array in, array out (the typings say otherwise).
      const [p] = chart.convertFromPixel([{ x: e.clientX - rect.left, y: e.clientY - rect.top }], { paneId: 'candle_pane' }) as unknown as Partial<Point>[]
      if (!p) return
      if (p.value === undefined) return
      setDrawingMenu(null)
      setChartMenu({ x: e.clientX, y: e.clientY, price: p.value, timestamp: p.timestamp })
    },
    [chart],
  )

  // ---- scroll to a requested time (strategy tester trade rows) ----------------------------
  // Older than what is loaded: scroll to the left edge, which makes the loader fetch an older
  // page; `loaded` then changes and we try again, until the bar is in memory or history ends.
  const chartFocus = useWorkspace((s) => s.chartFocus)
  const focusTries = useRef({ nonce: -1, tries: 0 })
  useEffect(() => {
    if (!chart || !chartFocus || status !== 'ready') return
    const tries = focusTries.current
    if (tries.nonce !== chartFocus.nonce) {
      tries.nonce = chartFocus.nonce
      tries.tries = 0
    } else if (tries.tries < 0) {
      return
    }
    const data = chart.getDataList()
    if (!data.length) return
    if (chartFocus.time < data[0].timestamp && tries.tries < 25) {
      tries.tries++
      chart.scrollToDataIndex(0, 0)
      return
    }
    tries.tries = -1
    // scrollToTimestamp puts the bar at the right edge; shift it to the middle of the pane.
    chart.scrollToTimestamp(chartFocus.time, 0)
    chart.scrollByDistance(-(chart.getSize('candle_pane', 'main')?.width ?? 0) / 2, 0)
  }, [chart, chartFocus, loaded, status])

  // ---- reset view (button appears once you scroll/zoom/stretch away from the latest bar) ------
  const [resetAt, setResetAt] = useState<{ right: number; top: number } | null>(null)
  const resetView = useCallback(() => {
    if (!chart) return
    resetChartView(chart)
    setResetAt(null)
  }, [chart])
  useEffect(() => {
    if (!chart) return
    let frame = 0
    const refresh = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!chartNeedsReset(chart)) return setResetAt(null)
        const pane = chart.getSize('candle_pane')
        const axis = chart.getSize('candle_pane', 'yAxis')
        if (!pane) return
        setResetAt({ right: (axis?.width ?? 60) + 12, top: pane.top + pane.height - 40 })
      })
    }
    const actions = ['onVisibleRangeChange', 'onZoom', 'onScroll', 'onPaneDrag'] as const
    actions.forEach((a) => chart.subscribeAction(a, refresh))
    const el = containerRef.current
    el?.addEventListener('pointerup', refresh)
    el?.addEventListener('dblclick', refresh)
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.code !== 'KeyR' || e.ctrlKey || e.metaKey) return
      if ((e.target as HTMLElement).closest('input, textarea, [contenteditable], .monaco-editor')) return
      e.preventDefault()
      resetChartView(chart)
      setResetAt(null)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(frame)
      actions.forEach((a) => chart.unsubscribeAction(a, refresh))
      el?.removeEventListener('pointerup', refresh)
      el?.removeEventListener('dblclick', refresh)
      window.removeEventListener('keydown', onKey)
    }
  }, [chart])

  const precision = chart?.getSymbol()?.pricePrecision ?? 2

  return (
    <div className="relative h-full w-full overflow-hidden" onContextMenu={onContextMenu}>
      <div ref={containerRef} className={cn('absolute inset-0 pl-12', activeTool === ERASER && 'eraser-mode')} />
      <DrawingToolbar
        onClear={() => {
          void drawings.clearAll().then(() => toast.success('All drawings removed'))
        }}
      />
      <StudyLegend chart={chart} states={studies} symbol={symbol} timeframe={timeframe} />
      <DrawingStyleBar selection={drawings.selection} onStyle={drawings.restyle} onToggleLock={drawings.toggleLock} onDelete={drawings.remove} />

      <AnimatePresence>
        {resetAt && status === 'ready' && (
          <motion.div
            key="reset"
            initial={{ opacity: 0, x: 8, scale: 0.9 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 8, scale: 0.9, transition: { duration: 0.12 } }}
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            className="absolute z-10"
            style={{ right: resetAt.right, top: resetAt.top }}
          >
            <Tooltip content="Reset chart: latest bar and current price" shortcut="Alt R" side="left">
              <button
                onClick={resetView}
                aria-label="Reset chart"
                className="panel flex h-7 items-center gap-1 rounded-full bg-elevated/95 px-2.5 text-[11px] font-medium text-muted shadow-lg backdrop-blur transition-colors hover:text-foreground [&_svg]:size-3.5"
              >
                <ChevronsRight /> Latest
              </button>
            </Tooltip>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Loading veil & error state */}
      <AnimatePresence>
        {status === 'loading' && (
          <motion.div
            key="loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.35 } }}
            className="pointer-events-none absolute inset-0 flex items-center justify-center pl-12"
          >
            <div className="flex items-end gap-1.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <motion.span
                  key={i}
                  className="w-1.5 rounded-full accent-gradient"
                  animate={{ height: [10, 28, 10] }}
                  transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.12, ease: 'easeInOut' }}
                />
              ))}
            </div>
          </motion.div>
        )}
        {status === 'error' && (
          <motion.div
            key="error"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex items-center justify-center pl-12"
          >
            <div className="panel max-w-sm rounded-xl p-6 text-center">
              <p className="font-medium">Couldn't load {symbol}</p>
              <p className="mt-1 text-sm text-muted">{error}</p>
              <Button className="mt-4" size="sm" onClick={() => setReloadKey((k) => k + 1)}>
                <RotateCw /> Retry
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Drawing context menu */}
      <FloatingMenu at={drawingMenu} onClose={() => setDrawingMenu(null)}>
        {drawingMenu && (
          <>
            <MenuHeader>{ALL_TOOLS.find((t) => t.name === drawingMenu.kind)?.label ?? 'Drawing'}</MenuHeader>
            {ALERTABLE.has(drawingMenu.kind) && (
              <MenuButton
                icon={<Bell />}
                onClick={() => {
                  showAlert(
                    { kind: 'drawing', symbol, timeframe, drawingId: drawingMenu.id, operator: 'crossing', name: `${symbol.split(':')[1]} crosses line` },
                    { drawingLabel: ALL_TOOLS.find((t) => t.name === drawingMenu.kind)?.label },
                  )
                  setDrawingMenu(null)
                }}
              >
                Alert when price crosses
              </MenuButton>
            )}
            <MenuButton
              icon={<Lock />}
              onClick={() => {
                drawings.toggleLock(drawingMenu.id)
                setDrawingMenu(null)
              }}
            >
              Lock / unlock
            </MenuButton>
            <MenuButton
              danger
              icon={<Trash2 />}
              onClick={() => {
                drawings.remove(drawingMenu.id)
                setDrawingMenu(null)
              }}
            >
              Delete
            </MenuButton>
          </>
        )}
      </FloatingMenu>

      {/* Chart context menu */}
      <FloatingMenu at={chartMenu} onClose={() => setChartMenu(null)}>
        {chartMenu && (
          <>
            <MenuHeader>
              <span className="tabular">{formatPrice(chartMenu.price, precision)}</span>
            </MenuHeader>
            <MenuButton
              icon={<Bell />}
              onClick={() => {
                const last = chart?.getDataList().at(-1)?.close ?? chartMenu.price
                const price = Number(chartMenu.price.toFixed(precision))
                showAlert({
                  kind: 'price',
                  symbol,
                  timeframe: '1m',
                  value: price,
                  operator: price >= last ? 'crossing_up' : 'crossing_down',
                  name: `${symbol.split(':')[1]} ${price >= last ? '≥' : '≤'} ${formatPrice(price, precision)}`,
                })
                setChartMenu(null)
              }}
            >
              Add alert at this price
            </MenuButton>
            {(['buy', 'sell'] as OrderSide[]).map((side) => {
              const last = chart?.getDataList().at(-1)?.close ?? chartMenu.price
              const price = Number(chartMenu.price.toFixed(precision))
              // Below the price a buy waits as a limit and a sell as a stop; above, the reverse.
              const orderType = (price < last) === (side === 'buy') ? 'limit' : 'stop'
              return (
                <MenuButton
                  key={side}
                  icon={side === 'buy' ? <ArrowUpRight /> : <ArrowDownRight />}
                  onClick={() => {
                    useTicket.getState().prefill({ side, orderType, price })
                    useWorkspace.getState().openSidePanel('trade')
                    setChartMenu(null)
                  }}
                >
                  {side === 'buy' ? 'Buy' : 'Sell'} {orderType} @ {formatPrice(price, precision)}
                </MenuButton>
              )
            })}
            <MenuButton
              icon={<Minus />}
              onClick={() => {
                drawings.addDrawing('horizontalStraightLine', [{ timestamp: chartMenu.timestamp, value: chartMenu.price }])
                setChartMenu(null)
              }}
            >
              Draw horizontal line
            </MenuButton>
            <MenuButton
              icon={<Slash />}
              onClick={() => {
                useWorkspace.getState().setDrawingTool('line')
                setChartMenu(null)
              }}
            >
              Draw line
            </MenuButton>
            <MenuButton
              icon={<RotateCcw />}
              onClick={() => {
                resetView()
                setChartMenu(null)
              }}
            >
              Reset chart view
            </MenuButton>
            <MenuButton
              icon={<Copy />}
              onClick={() => {
                void navigator.clipboard.writeText(chartMenu.price.toFixed(precision))
                toast.success('Price copied')
                setChartMenu(null)
              }}
            >
              Copy price
            </MenuButton>
          </>
        )}
      </FloatingMenu>

      {/* Text note editor */}
      <Dialog open={Boolean(textEdit)} onOpenChange={(o) => !o && textEdit && (drawings.setText(textEdit.id, textEdit.text), setTextEdit(null))}>
        <DialogContent title="Text note" className="w-[min(400px,calc(100vw-2rem))]">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (textEdit) drawings.setText(textEdit.id, textEdit.text)
              setTextEdit(null)
            }}
          >
            <div className="px-6 py-5">
              <Input autoFocus value={textEdit?.text ?? ''} onChange={(e) => setTextEdit((t) => (t ? { ...t, text: e.target.value } : t))} placeholder="Write a note…" />
            </div>
            <DialogFooter>
              <Button type="submit" variant="primary">
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/* ---- tiny floating menu (positioned at the mouse) ------------------------------------------ */

function FloatingMenu({ at, onClose, children }: { at: { x: number; y: number } | null; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    if (!at) return
    const close = () => onClose()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
    }
  }, [at, onClose])

  return (
    <AnimatePresence>
      {at && (
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.1 } }}
          transition={{ type: 'spring', stiffness: 520, damping: 34 }}
          style={{ left: Math.min(at.x, window.innerWidth - 240), top: Math.min(at.y, window.innerHeight - 220) }}
          className="panel fixed z-50 w-56 origin-top-left rounded-lg bg-elevated p-1"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function MenuHeader({ children }: { children: React.ReactNode }) {
  return <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-subtle">{children}</div>
}

function MenuButton({ icon, danger, onClick, children }: { icon: React.ReactNode; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={
        'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-surface-2 [&_svg]:size-4 [&_svg]:text-muted ' +
        (danger ? 'text-down hover:bg-down/10 [&_svg]:text-down' : '')
      }
    >
      {icon}
      {children}
    </button>
  )
}
