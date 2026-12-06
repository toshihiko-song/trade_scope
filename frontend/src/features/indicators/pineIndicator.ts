/**
 * Renders pinelite results on KLineChart.
 *
 * One generic indicator template ("PINE") is registered; each study instance carries its
 * script result in `extendData`. Plots become indicator figures (with per-bar colors),
 * while hlines, fills, shapes and background colors are painted in a custom `draw`.
 */
import { registerIndicator, type Chart, type IndicatorCreate, type IndicatorFigure, type KLineData } from 'klinecharts'

import { SERIES_COLORS } from '@/features/chart/theme'
import type { ScriptBox, ScriptLabel, ScriptPlot, ScriptResult, StrategyTrade } from '@/shared/lib/types'

export const PINE = 'PINE'
const CANDLE_PANE = 'candle_pane'

type Row = Record<string, number | string | undefined> & { __i?: number }

interface Extend {
  result: ScriptResult
  colors: string[]
}

let registered = false

export function registerPineIndicator() {
  if (registered) return
  registered = true
  registerIndicator<Row, number, Extend>({
    name: PINE,
    shortName: 'Script',
    precision: 4,
    figures: [],
    calc: (dataList: KLineData[], indicator) => {
      const ext = indicator.extendData
      if (!ext?.result) return dataList.map(() => ({}))
      const { result } = ext
      const index = new Map<number, number>()
      result.times.forEach((t, i) => index.set(t, i))
      return dataList.map((k) => {
        const i = index.get(k.timestamp)
        const row: Row = {}
        if (i === undefined) return row
        row.__i = i
        for (const p of result.plots) {
          const src = i - (p.offset || 0)
          const v = src >= 0 ? p.values[src] : null
          if (v !== null && v !== undefined && Number.isFinite(v)) row[p.id] = v
          const c = p.colors?.[src]
          if (c) row[`${p.id}__c`] = c
        }
        return row
      })
    },
    // Values are shown in our own StudyLegend; an empty data source keeps KLineChart's tooltip row blank.
    createTooltipDataSource: () => ({ name: '', calcParamsText: '', features: [], legends: [] }),
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      const ext = indicator.extendData
      if (!ext?.result) return false
      paintExtras(ctx, chart, indicator.result as Row[], ext.result, bounding, xAxis, yAxis, indicator.paneId === CANDLE_PANE)
      return false
    },
  })
}

function plotType(p: ScriptPlot): string {
  if (p.style === 'histogram' || p.style === 'columns') return 'bar'
  if (p.style === 'circles' || p.style === 'cross') return 'circle'
  return 'line'
}

function figuresFor(result: ScriptResult, colors: string[]): IndicatorFigure<Row>[] {
  return result.plots
    .filter((p) => p.display !== 'none')
    .map((p, n) => {
      const base = p.color ?? colors[n % colors.length]
      const type = plotType(p)
      return {
        key: p.id,
        title: `${p.title}: `,
        type,
        baseValue: type === 'bar' ? p.histbase || 0 : undefined,
        styles: ({ data }) => {
          const color = (data.current?.[`${p.id}__c`] as string | undefined) ?? base
          if (type === 'bar') return { color, style: 'fill', borderColor: color }
          if (type === 'circle') return { color, style: 'fill', borderColor: color }
          return { color, size: Math.max(1, p.linewidth || 1), style: p.style === 'stepline' ? 'solid' : 'solid' }
        },
      }
    })
}

export function studyIndicator(uid: string, result: ScriptResult, nonce: number): IndicatorCreate<Row, number, Extend> {
  const colors = SERIES_COLORS
  return {
    name: PINE,
    id: uid,
    shortName: result.meta.shortTitle || result.meta.title,
    precision: result.meta.precision ?? undefined,
    calcParams: [nonce],
    figures: figuresFor(result, colors),
    extendData: { result, colors },
    paneId: result.meta.overlay ? CANDLE_PANE : `pane_${uid}`,
  }
}

/** Create or update a study on the chart. Returns true when the pane layout changed. */
export function applyStudy(chart: Chart, uid: string, result: ScriptResult, visible: boolean): void {
  const existing = chart.getIndicators({ id: uid })[0]
  const desiredPane = result.meta.overlay ? CANDLE_PANE : `pane_${uid}`
  const create = { ...studyIndicator(uid, result, Date.now()), visible }
  if (existing && (existing.extendData as { result?: ScriptResult } | undefined)?.result === result) {
    // Same result: only visibility may have changed.
    if (existing.visible !== visible) chart.overrideIndicator({ id: uid, visible } as IndicatorCreate)
    return
  }
  // overrideIndicator() does not recalculate with new extendData, so a new result means re-creating the
  // indicator; a separate pane keeps the height the user gave it.
  const keepHeight = existing && existing.paneId === desiredPane && !result.meta.overlay ? chart.getSize(desiredPane)?.height : undefined
  if (existing) chart.removeIndicator({ id: uid })
  chart.createIndicator(create as IndicatorCreate, result.meta.overlay)
  if (!result.meta.overlay) chart.setPaneOptions({ id: desiredPane, height: keepHeight ?? 140, minHeight: 60 })
}

export function removeStudy(chart: Chart, uid: string) {
  chart.removeIndicator({ id: uid })
}

/* ---- custom painting ---------------------------------------------------------------------- */

interface Axis {
  convertToPixel: (v: number) => number
}

function paintExtras(
  ctx: CanvasRenderingContext2D,
  chart: Chart,
  rows: Row[],
  result: ScriptResult,
  bounding: { width: number; height: number },
  xAxis: Axis,
  yAxis: Axis,
  onCandlePane: boolean,
) {
  const { from, to } = chart.getVisibleRange()
  const barSpace = chart.getBarSpace().bar
  const data = chart.getDataList()
  ctx.save()

  // Background colors (behind everything else we paint).
  for (const bg of result.bgcolors) {
    for (let i = from; i < to; i++) {
      const ri = rows[i]?.__i
      const color = ri === undefined ? null : bg.colors[ri]
      if (!color) continue
      const x = xAxis.convertToPixel(i)
      ctx.fillStyle = color
      ctx.fillRect(x - barSpace / 2, 0, barSpace, bounding.height)
    }
  }

  // Fills between two plots or two hlines.
  const hlineY = new Map(result.hlines.map((h) => [h.id, h.price]))
  for (const f of result.fills) {
    const color = f.color ?? 'rgba(139,124,255,0.1)'
    if (hlineY.has(f.a) && hlineY.has(f.b)) {
      const ya = yAxis.convertToPixel(hlineY.get(f.a)!)
      const yb = yAxis.convertToPixel(hlineY.get(f.b)!)
      ctx.fillStyle = color
      ctx.fillRect(0, Math.min(ya, yb), bounding.width, Math.abs(yb - ya))
      continue
    }
    let segment: { x: number; ya: number; yb: number }[] = []
    const flush = () => {
      if (segment.length > 1) {
        ctx.beginPath()
        segment.forEach((p, k) => (k ? ctx.lineTo(p.x, p.ya) : ctx.moveTo(p.x, p.ya)))
        for (let k = segment.length - 1; k >= 0; k--) ctx.lineTo(segment[k].x, segment[k].yb)
        ctx.closePath()
        ctx.fillStyle = color
        ctx.fill()
      }
      segment = []
    }
    for (let i = from; i < to; i++) {
      const row = rows[i]
      const a = row?.[f.a]
      const b = row?.[f.b] ?? (hlineY.has(f.b) ? hlineY.get(f.b) : undefined)
      if (typeof a !== 'number' || typeof b !== 'number') {
        flush()
        continue
      }
      segment.push({ x: xAxis.convertToPixel(i), ya: yAxis.convertToPixel(a), yb: yAxis.convertToPixel(b) })
    }
    flush()
  }

  // Horizontal lines.
  for (const h of result.hlines) {
    const y = Math.round(yAxis.convertToPixel(h.price)) + 0.5
    ctx.strokeStyle = h.color ?? 'rgba(139,144,160,0.55)'
    ctx.lineWidth = h.linewidth || 1
    ctx.setLineDash(h.linestyle === 'dotted' ? [1, 3] : h.linestyle === 'solid' ? [] : [5, 4])
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(bounding.width, y)
    ctx.stroke()
  }
  ctx.setLineDash([])

  // Objects placed by time (line.new, box.new, label.new, strategy trades) map onto the loaded bars here.
  const trades = onCandlePane ? (result.strategy?.trades ?? []) : []
  let toIndex = (t: number) => t
  if ((result.lines?.length || result.boxes?.length || result.labels?.length || trades.length) && data.length) {
    const indexOf = new Map<number, number>()
    data.forEach((k, i) => indexOf.set(k.timestamp, i))
    const step = data.length > 1 ? data[data.length - 1].timestamp - data[data.length - 2].timestamp : 60_000
    toIndex = (t: number) => {
      const hit = indexOf.get(t)
      if (hit !== undefined) return hit
      // Between or beyond loaded bars: interpolate from the nearest edge.
      return t > data[data.length - 1].timestamp ? data.length - 1 + (t - data[data.length - 1].timestamp) / step : (t - data[0].timestamp) / step
    }
  }

  if (result.boxes?.length && data.length) paintBoxes(ctx, result.boxes, toIndex, bounding, xAxis, yAxis)

  // Lines from line.new(), placed by time so they line up whatever xloc the script used.
  if (result.lines?.length && data.length) {
    for (const ln of result.lines) {
      let x1 = xAxis.convertToPixel(toIndex(ln.t1))
      let y1 = yAxis.convertToPixel(ln.y1)
      let x2 = xAxis.convertToPixel(toIndex(ln.t2))
      let y2 = yAxis.convertToPixel(ln.y2)
      if (ln.extend !== 'none' && x1 !== x2) {
        const slope = (y2 - y1) / (x2 - x1)
        const [lx, rx] = x1 <= x2 ? [x1, x2] : [x2, x1]
        if (ln.extend === 'left' || ln.extend === 'both') {
          const ly = (x1 <= x2 ? y1 : y2) + slope * (0 - lx)
          if (x1 <= x2) [x1, y1] = [0, ly]
          else [x2, y2] = [0, ly]
        }
        if (ln.extend === 'right' || ln.extend === 'both') {
          const ry = (x1 <= x2 ? y2 : y1) + slope * (bounding.width - rx)
          if (x1 <= x2) [x2, y2] = [bounding.width, ry]
          else [x1, y1] = [bounding.width, ry]
        }
      }
      ctx.strokeStyle = ln.color ?? '#5ab9fc'
      ctx.lineWidth = ln.width || 1
      ctx.setLineDash(ln.style === 'dotted' ? [1.5, 3] : ln.style === 'dashed' ? [6, 4] : [])
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    }
    ctx.setLineDash([])
  }

  // Shapes (plotshape / plotchar / plotarrow).
  if (result.shapes.length) {
    const byIndex = new Map<number, number>()
    for (let i = from; i < to; i++) {
      const ri = rows[i]?.__i
      if (ri !== undefined) byIndex.set(ri, i)
    }
    for (const s of result.shapes) {
      for (const p of s.points) {
        const di = byIndex.get(p.index)
        if (di === undefined) continue
        const k = data[di]
        const x = xAxis.convertToPixel(di)
        const size = { tiny: 4, small: 5, normal: 7, auto: 6, large: 9, huge: 12 }[p.size] ?? 6
        let y: number
        let dir = 0 // -1: shape sits above the reference, +1: below
        if (p.location === 'abovebar' && onCandlePane && k) {
          y = yAxis.convertToPixel(k.high) - size - 6
          dir = -1
        } else if (p.location === 'belowbar' && onCandlePane && k) {
          y = yAxis.convertToPixel(k.low) + size + 6
          dir = 1
        } else if (p.location === 'top') {
          y = size + 4
        } else if (p.location === 'bottom') {
          y = bounding.height - size - 4
        } else if (p.value !== null) {
          y = yAxis.convertToPixel(p.value)
        } else {
          continue
        }
        const color = p.color ?? (dir <= 0 ? '#ff6d72' : '#3ddc9a')
        drawShape(ctx, p.shape, p.char, x, y, size, color)
        if (p.text) {
          ctx.fillStyle = p.textColor ?? color
          ctx.font = "500 10px 'Chivo Variable', sans-serif"
          ctx.textAlign = 'center'
          ctx.textBaseline = dir < 0 ? 'bottom' : 'top'
          ctx.fillText(p.text, x, dir < 0 ? y - size - 3 : y + size + 3)
        }
      }
    }
  }
  if (result.labels?.length && data.length) paintLabels(ctx, result.labels, toIndex, bounding, xAxis, yAxis)
  if (trades.length && data.length) paintTrades(ctx, trades, toIndex, from, to, xAxis, yAxis, data.length - 1)
  ctx.restore()
}

/* ---- boxes and labels ----------------------------------------------------------------------- */

const FONT_PX: Record<string, number> = { tiny: 9, small: 10, normal: 11, auto: 11, large: 14, huge: 18 }
const DASH: Record<string, number[]> = { dotted: [1.5, 3], dashed: [6, 4] }

function paintBoxes(
  ctx: CanvasRenderingContext2D,
  boxes: ScriptBox[],
  toIndex: (t: number) => number,
  bounding: { width: number; height: number },
  xAxis: Axis,
  yAxis: Axis,
) {
  // Bars are drawn centred on their index, so a box spans half a bar beyond its first and last bar.
  const half = Math.abs(xAxis.convertToPixel(1) - xAxis.convertToPixel(0)) / 2
  for (const b of boxes) {
    let x1 = xAxis.convertToPixel(toIndex(Math.min(b.t1, b.t2))) - half
    let x2 = xAxis.convertToPixel(toIndex(Math.max(b.t1, b.t2))) + half
    if (b.extend === 'left' || b.extend === 'both') x1 = 0
    if (b.extend === 'right' || b.extend === 'both') x2 = bounding.width
    if (x2 < 0 || x1 > bounding.width) continue
    const yTop = yAxis.convertToPixel(Math.max(b.top, b.bottom))
    const yBot = yAxis.convertToPixel(Math.min(b.top, b.bottom))
    const w = x2 - x1
    const h = Math.max(1, yBot - yTop)
    if (b.bgcolor) {
      ctx.fillStyle = b.bgcolor
      ctx.fillRect(x1, yTop, w, h)
    }
    if (b.borderColor && b.borderWidth > 0) {
      ctx.strokeStyle = b.borderColor
      ctx.lineWidth = b.borderWidth
      ctx.setLineDash(DASH[b.borderStyle] ?? [])
      ctx.strokeRect(Math.round(x1) + 0.5, Math.round(yTop) + 0.5, Math.round(w), Math.round(h))
    }
    if (b.text) {
      const px = FONT_PX[b.textSize] ?? 11
      ctx.font = `500 ${px}px 'Chivo Variable', sans-serif`
      ctx.fillStyle = b.textColor ?? '#e9edf3'
      ctx.textAlign = b.textHalign === 'left' ? 'left' : b.textHalign === 'right' ? 'right' : 'center'
      const tx = b.textHalign === 'left' ? x1 + 4 : b.textHalign === 'right' ? x2 - 4 : x1 + w / 2
      const lines = b.text.split('\n')
      const blockH = lines.length * (px + 2)
      const top = b.textValign === 'top' ? yTop + 4 : b.textValign === 'bottom' ? yTop + h - blockH - 4 : yTop + (h - blockH) / 2
      ctx.textBaseline = 'top'
      lines.forEach((ln, i) => ctx.fillText(ln, tx, top + i * (px + 2)))
    }
  }
  ctx.setLineDash([])
}

function paintLabels(
  ctx: CanvasRenderingContext2D,
  labels: ScriptLabel[],
  toIndex: (t: number) => number,
  bounding: { width: number; height: number },
  xAxis: Axis,
  yAxis: Axis,
) {
  for (const lb of labels) {
    const x = xAxis.convertToPixel(toIndex(lb.t))
    const y = yAxis.convertToPixel(lb.y)
    if (x < -200 || x > bounding.width + 200) continue
    const px = FONT_PX[lb.size] ?? 11
    const color = lb.color ?? '#5ab9fc'
    const style = lb.style
    const lines = lb.text ? lb.text.split('\n') : []

    // Marker-only styles (no bubble).
    if (!style.startsWith('label_') && style !== 'text_outline' && style !== 'none') {
      const size = px / 2 + 2
      drawShape(ctx, style, null, x, y, size, color)
      if (lines.length) drawTextBlock(ctx, lines, x, style.endsWith('down') ? y - size - 4 : y + size + 4, px, lb.textColor ?? color, style.endsWith('down') ? 'bottom' : 'top', lb.textAlign)
      continue
    }
    if (style === 'none' || style === 'text_outline') {
      if (lines.length) drawTextBlock(ctx, lines, x, y, px, lb.textColor ?? color, 'middle', lb.textAlign)
      continue
    }

    // Bubble with a pointer at (x, y).
    ctx.font = `500 ${px}px 'Chivo Variable', sans-serif`
    const lineH = px + 3
    const textW = Math.max(0, ...lines.map((l) => ctx.measureText(l).width))
    const padX = 6
    const padY = 4
    const w = Math.max(lines.length ? textW + padX * 2 : 12, 12)
    const h = lines.length ? lines.length * lineH + padY * 2 - 3 : 12
    const tip = 5
    let bx = x - w / 2
    let by = y - tip - h // label_down: bubble above the point, pointer down
    if (style === 'label_up') by = y + tip
    else if (style === 'label_left') [bx, by] = [x + tip, y - h / 2]
    else if (style === 'label_right') [bx, by] = [x - tip - w, y - h / 2]
    else if (style === 'label_center') by = y - h / 2
    else if (style === 'label_upper_left') [bx, by] = [x + tip, y + tip]
    else if (style === 'label_upper_right') [bx, by] = [x - tip - w, y + tip]
    else if (style === 'label_lower_left') [bx, by] = [x + tip, y - tip - h]
    else if (style === 'label_lower_right') [bx, by] = [x - tip - w, y - tip - h]

    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(bx, by, w, h, 3)
    ctx.fill()
    ctx.beginPath()
    if (style === 'label_down') {
      ctx.moveTo(x - tip, by + h)
      ctx.lineTo(x, y)
      ctx.lineTo(x + tip, by + h)
    } else if (style === 'label_up') {
      ctx.moveTo(x - tip, by)
      ctx.lineTo(x, y)
      ctx.lineTo(x + tip, by)
    } else if (style === 'label_left') {
      ctx.moveTo(bx, y - tip)
      ctx.lineTo(x, y)
      ctx.lineTo(bx, y + tip)
    } else if (style === 'label_right') {
      ctx.moveTo(bx + w, y - tip)
      ctx.lineTo(x, y)
      ctx.lineTo(bx + w, y + tip)
    }
    ctx.fill()
    if (lines.length) {
      ctx.fillStyle = lb.textColor ?? '#ffffff'
      ctx.textBaseline = 'top'
      ctx.textAlign = lb.textAlign === 'left' ? 'left' : lb.textAlign === 'right' ? 'right' : 'center'
      const tx = lb.textAlign === 'left' ? bx + padX : lb.textAlign === 'right' ? bx + w - padX : bx + w / 2
      lines.forEach((ln, i) => ctx.fillText(ln, tx, by + padY + i * lineH))
    }
  }
}

function drawTextBlock(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  px: number,
  color: string,
  anchor: 'top' | 'bottom' | 'middle',
  align: string,
) {
  const lineH = px + 3
  const blockH = lines.length * lineH
  const top = anchor === 'top' ? y : anchor === 'bottom' ? y - blockH : y - blockH / 2
  ctx.font = `500 ${px}px 'Chivo Variable', sans-serif`
  ctx.fillStyle = color
  ctx.textBaseline = 'top'
  ctx.textAlign = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center'
  lines.forEach((ln, i) => ctx.fillText(ln, x, top + i * lineH))
}

/* ---- strategy trades ------------------------------------------------------------------------ */

const UP = '#3ddc9a'
const DOWN = '#ff6d72'

function paintTrades(
  ctx: CanvasRenderingContext2D,
  trades: StrategyTrade[],
  toIndex: (t: number) => number,
  from: number,
  to: number,
  xAxis: Axis,
  yAxis: Axis,
  lastIndex: number,
) {
  for (const t of trades) {
    const i1 = toIndex(t.entryTime)
    const i2 = t.exitTime === null ? lastIndex : toIndex(t.exitTime)
    if (i2 < from - 1 || i1 > to + 1) continue
    const long = t.direction === 'long'
    const x1 = xAxis.convertToPixel(i1)
    const y1 = yAxis.convertToPixel(t.entryPrice)
    // Connector from entry to exit, coloured by the trade's result.
    const win = t.pnl >= 0
    if (t.exitPrice !== null) {
      const x2 = xAxis.convertToPixel(i2)
      const y2 = yAxis.convertToPixel(t.exitPrice)
      ctx.strokeStyle = win ? 'rgba(61,214,192,0.75)' : 'rgba(255,122,138,0.75)'
      ctx.lineWidth = 1.25
      ctx.setLineDash([2, 3])
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
      ctx.setLineDash([])
      // Exit: a small cross at the fill, with the result.
      ctx.strokeStyle = win ? UP : DOWN
      ctx.lineWidth = 1.75
      ctx.beginPath()
      ctx.moveTo(x2 - 3.5, y2 - 3.5)
      ctx.lineTo(x2 + 3.5, y2 + 3.5)
      ctx.moveTo(x2 + 3.5, y2 - 3.5)
      ctx.lineTo(x2 - 3.5, y2 + 3.5)
      ctx.stroke()
      const label = `${t.exitComment ?? 'Exit'} ${t.pnlPercent >= 0 ? '+' : ''}${t.pnlPercent.toFixed(2)}%`
      tradeLabel(ctx, x2, long ? y2 - 10 : y2 + 10, label, win ? UP : DOWN, long ? 'above' : 'below')
    }
    // Entry: a triangle pointing in the trade's direction, just past the fill price.
    const color = long ? UP : DOWN
    const ty = long ? y1 + 9 : y1 - 9
    ctx.fillStyle = color
    ctx.beginPath()
    if (long) {
      ctx.moveTo(x1, ty - 5)
      ctx.lineTo(x1 + 5, ty + 4)
      ctx.lineTo(x1 - 5, ty + 4)
    } else {
      ctx.moveTo(x1, ty + 5)
      ctx.lineTo(x1 + 5, ty - 4)
      ctx.lineTo(x1 - 5, ty - 4)
    }
    ctx.closePath()
    ctx.fill()
    tradeLabel(ctx, x1, long ? ty + 8 : ty - 8, `${long ? 'Long' : 'Short'}${t.entryComment ? ` · ${t.entryComment}` : ''}`, color, long ? 'below' : 'above')
  }
}

function tradeLabel(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string, side: 'above' | 'below') {
  ctx.font = "500 10px 'Chivo Variable', sans-serif"
  const w = ctx.measureText(text).width + 10
  const h = 15
  const top = side === 'above' ? y - h : y
  ctx.fillStyle = 'rgba(14,16,22,0.82)'
  ctx.beginPath()
  ctx.roundRect(x - w / 2, top, w, h, 4)
  ctx.fill()
  ctx.strokeStyle = color
  ctx.globalAlpha = 0.55
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, top + h / 2 + 0.5)
}

function drawShape(ctx: CanvasRenderingContext2D, shape: string, char: string | null, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.beginPath()
  switch (shape) {
    case 'triangleup':
    case 'arrowup':
    case 'labelup':
      ctx.moveTo(x, y - r)
      ctx.lineTo(x + r, y + r * 0.8)
      ctx.lineTo(x - r, y + r * 0.8)
      ctx.closePath()
      ctx.fill()
      break
    case 'triangledown':
    case 'arrowdown':
    case 'labeldown':
      ctx.moveTo(x, y + r)
      ctx.lineTo(x + r, y - r * 0.8)
      ctx.lineTo(x - r, y - r * 0.8)
      ctx.closePath()
      ctx.fill()
      break
    case 'circle':
      ctx.arc(x, y, r * 0.75, 0, Math.PI * 2)
      ctx.fill()
      break
    case 'square':
      ctx.fillRect(x - r * 0.7, y - r * 0.7, r * 1.4, r * 1.4)
      break
    case 'diamond':
      ctx.moveTo(x, y - r)
      ctx.lineTo(x + r, y)
      ctx.lineTo(x, y + r)
      ctx.lineTo(x - r, y)
      ctx.closePath()
      ctx.fill()
      break
    case 'cross':
      ctx.moveTo(x - r, y)
      ctx.lineTo(x + r, y)
      ctx.moveTo(x, y - r)
      ctx.lineTo(x, y + r)
      ctx.stroke()
      break
    case 'char':
      ctx.font = `${r * 2}px 'Chivo Variable', sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(char ?? '★', x, y)
      break
    case 'flag':
      ctx.moveTo(x - r * 0.6, y + r)
      ctx.lineTo(x - r * 0.6, y - r)
      ctx.lineTo(x + r, y - r * 0.4)
      ctx.lineTo(x - r * 0.6, y + r * 0.2)
      ctx.fill()
      break
    default: // xcross
      ctx.moveTo(x - r * 0.7, y - r * 0.7)
      ctx.lineTo(x + r * 0.7, y + r * 0.7)
      ctx.moveTo(x + r * 0.7, y - r * 0.7)
      ctx.lineTo(x - r * 0.7, y + r * 0.7)
      ctx.stroke()
  }
}
