/** "Reset chart": back to the latest bar, default zoom, and an auto-fitted price axis. */
import type { Chart } from 'klinecharts'

const DEFAULT_BAR_SPACE = 10 // KLineChart's initial bar width
const CANDLE_PANE = 'candle_pane'

interface AutoScaleAxis {
  getAutoCalcTickFlag?: () => boolean
}

/** True when the price axis was stretched/dragged by hand, so it no longer follows the visible bars. */
function priceAxisManual(chart: Chart): boolean {
  const axes = chart.getYAxes({ paneId: CANDLE_PANE }) as unknown as AutoScaleAxis[]
  return axes.some((a) => a.getAutoCalcTickFlag?.() === false)
}

/** True when the newest bar is scrolled out of view or the price axis is no longer automatic. */
export function chartNeedsReset(chart: Chart): boolean {
  const n = chart.getDataList().length
  if (!n) return false
  return chart.getVisibleRange().realTo < n - 0.5 || priceAxisManual(chart)
}

export function resetChartView(chart: Chart) {
  // KLineChart has no public API for this; it is what double-clicking the price axis does.
  ;(chart as unknown as { _resetYAxisAutoCalcTickFlag?: () => void })._resetYAxisAutoCalcTickFlag?.()
  chart.setBarSpace(DEFAULT_BAR_SPACE)
  chart.scrollToRealTime(220)
  chart.resize()
}
