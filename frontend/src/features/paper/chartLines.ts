/**
 * Price lines on the chart for paper positions and pending orders.
 *
 * - Entry line: side, leverage, size and live P&L, with "+SL" / "+TP" buttons when unset.
 * - SL / TP lines: drag to move (saved on release, P&L shown live while dragging); "✕" removes.
 * - Liquidation and pending-order lines: display only.
 *
 * Lines keep stable ids and are updated in place, so a price tick never interrupts a drag.
 */
import { type Chart, type OverlayCreate, type OverlayEvent, type OverlayFigure, registerOverlay } from 'klinecharts'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'

import { formatMoney, formatPercent, formatQty } from '@/features/backtest/format'
import { PALETTE } from '@/features/chart/theme'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol, formatPrice } from '@/shared/lib/format'

import { type LivePosition, useLivePositions, usePaperOrders, useUpdatePosition } from './api'
import { bracketError, defaultBracket, pnlAt } from './calc'
import type { PositionSide } from './types'

const GROUP = 'paper-lines'
const WARN = '#f5b14c'
const NAME = 'paperLine'

type Kind = 'entry' | 'sl' | 'tp' | 'liq' | 'order'

interface LineData {
  kind: Kind
  positionId?: number
  color: string
  dash: 'solid' | 'dashed' | 'dotted'
  precision: number
  /** Fixed text (entry, liquidation, order lines). */
  label: string
  // For live SL/TP labels:
  side?: PositionSide
  entry?: number
  quantity?: number
  hasSl?: boolean
  hasTp?: boolean
}

const TEXT = { color: '#fff', size: 11, paddingLeft: 6, paddingRight: 6, paddingTop: 3, paddingBottom: 3, borderRadius: 4 }

function chip(key: string, x: number, y: number, text: string, color: string, extra: object = {}): OverlayFigure {
  return {
    key,
    type: 'text',
    attrs: { x, y, text, align: 'left', baseline: 'middle' },
    styles: { ...TEXT, backgroundColor: color, borderColor: color, ...extra },
  }
}

let registered = false

function register() {
  if (registered) return
  registered = true
  registerOverlay<LineData>({
    name: NAME,
    totalStep: 2,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      const d = overlay.extendData
      const y = coordinates[0]?.y
      const value = overlay.points[0]?.value
      if (!d || y === undefined || value === undefined) return []
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: { color: d.color, size: d.kind === 'sl' || d.kind === 'tp' ? 1.5 : 1, style: d.dash === 'solid' ? 'solid' : 'dashed', dashedValue: d.dash === 'dotted' ? [2, 3] : [6, 4] },
          ignoreEvent: d.kind !== 'sl' && d.kind !== 'tp',
        },
      ]
      if (d.kind === 'sl' || d.kind === 'tp') {
        // A wider invisible band so the thin line is easy to grab.
        figures.push({ type: 'rect', attrs: { x: 0, y: y - 5, width: bounding.width, height: 10 }, styles: { style: 'fill', color: 'rgba(0,0,0,0)' } })
        const pnl = pnlAt(d.side!, d.entry!, value, d.quantity!)
        const pct = ((value - d.entry!) / d.entry!) * 100
        figures.push(chip('remove', 8, y, '✕', d.color, { paddingLeft: 5, paddingRight: 5 }))
        figures.push(chip('label', 30, y, `⇅ ${d.kind === 'sl' ? 'SL' : 'TP'}  ${formatMoney(pnl, true)}  (${formatPercent(pct)})`, d.color))
      } else if (d.kind === 'entry') {
        let x = 8
        if (!d.hasSl) {
          figures.push(chip('add-sl', x, y, '+ SL', 'rgba(120,124,140,0.9)'))
          x += 44
        }
        if (!d.hasTp) {
          figures.push(chip('add-tp', x, y, '+ TP', 'rgba(120,124,140,0.9)'))
          x += 44
        }
        figures.push({ ...chip('label', x, y, d.label, d.color), ignoreEvent: true })
      } else {
        figures.push({ ...chip('label', 8, y, d.label, d.color), ignoreEvent: true })
      }
      return figures
    },
    createYAxisFigures: ({ coordinates, overlay }) => {
      const d = overlay.extendData
      const y = coordinates[0]?.y
      const value = overlay.points[0]?.value
      if (!d || y === undefined || value === undefined) return []
      return [
        {
          type: 'text',
          attrs: { x: 0, y, text: formatPrice(value, d.precision), align: 'left', baseline: 'middle' },
          styles: { ...TEXT, backgroundColor: d.color, borderColor: d.color, paddingLeft: 4, paddingRight: 4, borderRadius: 2 },
          ignoreEvent: true,
        },
      ]
    },
  })
}

interface Desired {
  id: string
  value: number
  data: LineData
  lock: boolean
}

function desiredLines(positions: LivePosition[], orders: ReturnType<typeof usePaperOrders>['data'], symbol: string, precision: number, theme: 'dark' | 'light'): Desired[] {
  const c = PALETTE[theme]
  const out: Desired[] = []
  for (const p of positions.filter((x) => x.symbol === symbol)) {
    const color = p.side === 'long' ? c.up : c.down
    const pnl = p.pnl === null ? '' : ` · ${formatMoney(p.pnl, true)} (${formatPercent(p.roe)})`
    const base = { positionId: p.id, precision, side: p.side, entry: p.entryPrice, quantity: p.quantity }
    out.push({
      id: `paper-entry-${p.id}`,
      value: p.entryPrice,
      lock: p.stopLoss !== null && p.takeProfit !== null, // only clickable while a +SL/+TP button shows
      data: { ...base, kind: 'entry', color, dash: 'solid', label: `${p.side.toUpperCase()} ${p.leverage}× ${p.marginMode === 'cross' ? 'CROSS ' : ''}${formatQty(p.quantity)}${pnl}`, hasSl: p.stopLoss !== null, hasTp: p.takeProfit !== null },
    })
    if (p.stopLoss !== null) out.push({ id: `paper-sl-${p.id}`, value: p.stopLoss, lock: false, data: { ...base, kind: 'sl', color: c.down, dash: 'dashed', label: '' } })
    if (p.takeProfit !== null) out.push({ id: `paper-tp-${p.id}`, value: p.takeProfit, lock: false, data: { ...base, kind: 'tp', color: c.up, dash: 'dashed', label: '' } })
    if (p.liq !== null) {
      const label = p.marginMode === 'cross' ? `Liq ≈ (cross) · ${p.side} ${p.leverage}×` : `Liq · ${p.side} ${p.leverage}×`
      out.push({ id: `paper-liq-${p.id}`, value: p.liq, lock: true, data: { ...base, kind: 'liq', color: WARN, dash: 'dotted', label } })
    }
  }
  for (const o of (orders ?? []).filter((x) => x.symbol === symbol && x.price !== null)) {
    out.push({
      id: `paper-order-${o.id}`,
      value: o.price!,
      lock: true,
      data: { kind: 'order', color: c.accent, dash: 'dashed', precision, label: `${o.side === 'buy' ? 'BUY' : 'SELL'} ${o.orderType.toUpperCase()} ${o.leverage}× ${formatQty(o.quantity)}` },
    })
  }
  return out
}

/** Keep the chart's paper lines in step with positions, orders and live P&L for `symbol`. */
export function usePaperLines(chart: Chart | null, symbol: string) {
  const { positions } = useLivePositions()
  const { data: orders } = usePaperOrders()
  const theme = useWorkspace((s) => s.theme)
  const update = useUpdatePosition()

  const dragging = useRef(new Set<string>())
  const latest = useRef<{ lines: Map<string, Desired>; positions: Map<number, LivePosition> }>({ lines: new Map(), positions: new Map() })
  const updateRef = useRef(update)
  const chartRef = useRef(chart)
  useEffect(() => {
    updateRef.current = update
    chartRef.current = chart
  })

  // Event handlers are attached once per overlay and read the latest state through refs.
  const handlers = useRef({
    onPressedMoveStart: (e: OverlayEvent<LineData>) => {
      dragging.current.add(e.overlay.id)
    },
    onPressedMoveEnd: (e: OverlayEvent<LineData>) => {
      const id = e.overlay.id
      dragging.current.delete(id)
      const d = e.overlay.extendData
      const line = latest.current.lines.get(id)
      const revert = () => line && chartRef.current?.overrideOverlay({ id, points: [{ timestamp: e.overlay.points[0]?.timestamp, value: line.value }] })
      if (!d || (d.kind !== 'sl' && d.kind !== 'tp') || d.positionId === undefined) return revert()
      const p = latest.current.positions.get(d.positionId)
      const raw = e.overlay.points[0]?.value
      if (!p || raw === undefined) return revert()
      const value = Number(raw.toFixed(d.precision))
      if (line && value === Number(line.value.toFixed(d.precision))) return revert() // a click, not a drag
      const which = d.kind === 'sl' ? 'stopLoss' : 'takeProfit'
      const error = bracketError(p.side, which, value, p.mark ?? p.entryPrice)
      if (error) {
        toast.error(error)
        return revert()
      }
      updateRef.current.mutate(
        { id: p.id, [which]: value },
        {
          onSuccess: () => toast.success(`${d.kind === 'sl' ? 'Stop loss' : 'Take profit'} moved to ${formatPrice(value, d.precision)}`, { description: displaySymbol(p.symbol) }),
          onError: (err) => {
            toast.error('Could not move it', { description: err.message })
            revert()
          },
        },
      )
    },
    onClick: (e: OverlayEvent<LineData>) => {
      const d = e.overlay.extendData
      const key = e.figure?.key
      const p = d?.positionId === undefined ? undefined : latest.current.positions.get(d.positionId)
      if (!d || !p || !key) return
      const mark = p.mark ?? p.entryPrice
      const precision = d.precision
      if (key === 'add-sl' || key === 'add-tp') {
        const which = key === 'add-sl' ? 'stopLoss' : 'takeProfit'
        const value = Number(defaultBracket(p.side, which, p.entryPrice, mark).toFixed(precision))
        updateRef.current.mutate(
          { id: p.id, [which]: value },
          {
            onSuccess: () => toast.success(`${which === 'stopLoss' ? 'Stop loss' : 'Take profit'} added — drag the line to adjust`),
            onError: (err) => toast.error('Could not add it', { description: err.message }),
          },
        )
      } else if (key === 'remove' && (d.kind === 'sl' || d.kind === 'tp')) {
        const which = d.kind === 'sl' ? 'stopLoss' : 'takeProfit'
        updateRef.current.mutate(
          { id: p.id, [which]: null },
          {
            onSuccess: () => toast.success(`${d.kind === 'sl' ? 'Stop loss' : 'Take profit'} removed`),
            onError: (err) => toast.error('Could not remove it', { description: err.message }),
          },
        )
      }
    },
  })

  useEffect(() => {
    if (!chart) return
    register()
    const precision = chart.getSymbol()?.pricePrecision ?? 2
    const desired = desiredLines(positions, orders, symbol, precision, theme)
    latest.current = { lines: new Map(desired.map((l) => [l.id, l])), positions: new Map(positions.map((p) => [p.id, p])) }

    const existing = new Set(chart.getOverlays({ groupId: GROUP }).map((o) => o.id))
    for (const id of existing) {
      if (!latest.current.lines.has(id)) {
        chart.removeOverlay({ id })
        dragging.current.delete(id)
      }
    }
    // Any timestamp works for a full-width line; only the price matters.
    const timestamp = chart.getDataList().at(-1)?.timestamp ?? Date.now()
    for (const l of desired) {
      if (dragging.current.has(l.id)) continue
      if (existing.has(l.id)) {
        chart.overrideOverlay({ id: l.id, lock: l.lock, points: [{ timestamp, value: l.value }], extendData: l.data })
      } else {
        chart.createOverlay({
          ...handlers.current,
          id: l.id,
          name: NAME,
          groupId: GROUP,
          lock: l.lock,
          zLevel: 10,
          points: [{ timestamp, value: l.value }],
          extendData: l.data,
        } as unknown as OverlayCreate)
      }
    }
  }, [chart, symbol, positions, orders, theme])

  useEffect(() => () => void chart?.removeOverlay({ groupId: GROUP }), [chart])
}
