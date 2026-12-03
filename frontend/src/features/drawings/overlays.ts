/** Custom drawing overlays on top of KLineChart's built-ins. */
import { type Chart, type Coordinate, type OverlayFigure, type OverlayPerformEventParams, type OverlayTemplate, type Point, registerOverlay } from 'klinecharts'

let registered = false

/* ---- Shift-to-straighten ------------------------------------------------------------------- */

let shiftHeld = false
let snapChart: Chart | null = null

/** The chart that pixel snapping converts against (there is one chart). */
export function setSnapChart(chart: Chart | null) {
  snapChart = chart
}

function trackShift() {
  const update = (e: KeyboardEvent | MouseEvent) => {
    shiftHeld = e.shiftKey
  }
  window.addEventListener('keydown', update, true)
  window.addEventListener('keyup', update, true)
  window.addEventListener('pointermove', update, true)
  window.addEventListener('blur', () => (shiftHeld = false))
}

const STEP = Math.PI / 4

/**
 * While Shift is held, the moving end of a two-point line snaps to the nearest 45° angle from the
 * other end (on screen), so lines come out perfectly horizontal, vertical or diagonal.
 * KLineChart lets us rewrite `performPoint` in place, both while drawing and while dragging a handle.
 */
export function snapWithShift({ points, performPointIndex, performPoint }: OverlayPerformEventParams) {
  if (!shiftHeld || !snapChart || points.length < 2 || performPointIndex > 1) return
  const anchor = points[performPointIndex === 0 ? 1 : 0]
  if (anchor?.value === undefined || performPoint.value === undefined) return
  const [a, p] = snapChart.convertToPixel([anchor, performPoint], { paneId: 'candle_pane' }) as Partial<Coordinate>[]
  if (a?.x === undefined || a.y === undefined || p?.x === undefined || p.y === undefined) return
  const dx = p.x - a.x
  const dy = p.y - a.y
  const angle = Math.round(Math.atan2(dy, dx) / STEP) * STEP
  const along = dx * Math.cos(angle) + dy * Math.sin(angle)
  const horizontal = Math.abs(Math.sin(angle)) < 1e-6
  const vertical = Math.abs(Math.cos(angle)) < 1e-6
  const [q] = snapChart.convertFromPixel(
    [{ x: a.x + along * Math.cos(angle), y: a.y + along * Math.sin(angle) }],
    { paneId: 'candle_pane' },
  ) as unknown as Partial<Point>[]
  if (!q) return
  if (vertical) {
    performPoint.timestamp = anchor.timestamp
    performPoint.dataIndex = anchor.dataIndex
  } else {
    if (q.timestamp !== undefined) performPoint.timestamp = q.timestamp
    if (q.dataIndex !== undefined) performPoint.dataIndex = q.dataIndex
  }
  // Exact price for horizontal lines, so alerts on them use a clean level.
  performPoint.value = horizontal ? anchor.value : (q.value ?? performPoint.value)
}

/** A straight line between two points; drag either end to resize, hold Shift to straighten. */
function straightLineTemplate(name: string): OverlayTemplate {
  return {
    name,
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates }) =>
      coordinates.length === 2 ? [{ type: 'line', attrs: { coordinates } }] : [],
    performEventMoveForDrawing: snapWithShift,
    performEventPressedMove: snapWithShift,
  }
}

export function registerCustomOverlays() {
  if (registered) return
  registered = true
  trackShift()

  registerOverlay(straightLineTemplate('line'))
  // The built-in trend line gets the same Shift behaviour.
  registerOverlay(straightLineTemplate('segment'))

  registerOverlay({
    name: 'rectangle',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates }) => {
      if (coordinates.length < 2) return []
      const [a, b] = coordinates
      return [
        {
          type: 'polygon',
          attrs: { coordinates: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] },
          styles: { style: 'stroke_fill' },
        },
      ]
    },
  })

  registerOverlay<{ text?: string }>({
    name: 'textNote',
    totalStep: 2,
    needDefaultPointFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      const text = overlay.extendData?.text || 'Note'
      return [
        {
          type: 'text',
          attrs: { x: coordinates[0].x, y: coordinates[0].y, text, align: 'left', baseline: 'bottom' },
          styles: { paddingLeft: 8, paddingRight: 8, paddingTop: 5, paddingBottom: 5, borderRadius: 6, size: 12 },
        },
      ]
    },
  })

  // Measure tool: shows price change, % and bar count between two points.
  registerOverlay({
    name: 'priceRange',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return []
      const [a, b] = coordinates
      const [pa, pb] = overlay.points
      const up = (pb.value ?? 0) >= (pa.value ?? 0)
      const color = up ? 'rgba(61,214,192,' : 'rgba(255,122,138,'
      const diff = (pb.value ?? 0) - (pa.value ?? 0)
      const pct = pa.value ? (diff / pa.value) * 100 : 0
      const bars = (pb.dataIndex ?? 0) - (pa.dataIndex ?? 0)
      const digits = Math.abs(pa.value ?? 0) >= 1 ? 2 : 6
      const label = `${diff >= 0 ? '+' : ''}${diff.toFixed(digits)}  (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)  ${bars} bars`
      const midX = (a.x + b.x) / 2
      const figures: OverlayFigure[] = [
        {
          type: 'rect',
          attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) },
          styles: { style: 'fill', color: `${color}0.13)` },
        },
        {
          type: 'line',
          attrs: { coordinates: [{ x: midX, y: a.y }, { x: midX, y: b.y }] },
          styles: { color: `${color}0.9)`, size: 1 },
        },
        {
          type: 'text',
          attrs: { x: midX, y: up ? Math.min(a.y, b.y) - 6 : Math.max(a.y, b.y) + 6, text: label, align: 'center', baseline: up ? 'bottom' : 'top' },
          styles: {
            color: '#fff',
            backgroundColor: `${color}0.92)`,
            borderColor: 'transparent',
            paddingLeft: 8,
            paddingRight: 8,
            paddingTop: 4,
            paddingBottom: 4,
            borderRadius: 6,
            size: 11,
          },
        },
      ]
      return figures
    },
  })
}
