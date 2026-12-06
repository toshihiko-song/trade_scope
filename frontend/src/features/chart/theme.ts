import type { DeepPartial, Styles } from 'klinecharts'

import type { Theme } from '@/features/workspace/store'

/** The chart's figures are read, so they are set in the mono of the interface. */
export const MONO_FONT = "'Chivo Mono Variable', ui-monospace, monospace"
const SANS_FONT = "'Chivo Variable', ui-sans-serif, sans-serif"

/** Chart palettes. Canvas needs concrete colors, so these mirror the CSS tokens in index.css. */
export const PALETTE = {
  dark: {
    up: '#3ddc9a',
    down: '#ff6d72',
    neutral: '#7b8798',
    text: '#7b8798',
    textStrong: '#e9edf3',
    grid: 'rgba(255,255,255,0.038)',
    axis: 'rgba(255,255,255,0.07)',
    crosshair: 'rgba(148,158,174,0.5)',
    tag: '#212a3a',
    accent: '#5ab9fc',
    accent2: '#5ab9fc',
    surface: '#121825',
  },
  light: {
    up: '#0b7a5c',
    down: '#d4344a',
    neutral: '#616b7b',
    text: '#616b7b',
    textStrong: '#0d131c',
    grid: 'rgba(13,19,28,0.055)',
    axis: 'rgba(13,19,28,0.09)',
    crosshair: 'rgba(86,96,114,0.42)',
    tag: '#eef1f6',
    accent: '#0a6ed1',
    accent2: '#0a6ed1',
    surface: '#ffffff',
  },
} as const

/**
 * Colours for script plots with no explicit colour. Distinct in hue at a 1px stroke, and none
 * of them violet — the palette keeps blue for the interface and green/coral for direction, so a
 * plot never reads as a price signal it is not.
 */
export const SERIES_COLORS = ['#5ab9fc', '#3ddc9a', '#f5c14c', '#ff6d72', '#22d3ee', '#a3e635', '#fb923c', '#f472a0']

export type ChartPalette = (typeof PALETTE)[Theme]

export function chartStyles(theme: Theme, candleType: string): DeepPartial<Styles> {
  const c = PALETTE[theme]
  const font = MONO_FONT
  const areaFill = theme === 'dark' ? 'rgba(90,185,252,' : 'rgba(10,110,209,'
  const overlayFill = theme === 'dark' ? 'rgba(90,185,252,0.12)' : 'rgba(10,110,209,0.1)'
  return {
    grid: {
      horizontal: { color: c.grid, style: 'solid' },
      vertical: { color: c.grid, style: 'solid' },
    },
    candle: {
      type: candleType as Styles['candle']['type'],
      bar: {
        upColor: c.up,
        downColor: c.down,
        noChangeColor: c.neutral,
        upBorderColor: c.up,
        downBorderColor: c.down,
        noChangeBorderColor: c.neutral,
        upWickColor: c.up,
        downWickColor: c.down,
        noChangeWickColor: c.neutral,
      },
      area: {
        lineColor: c.accent,
        lineSize: 2,
        backgroundColor: [
          { offset: 0, color: `${areaFill}0.26)` },
          { offset: 1, color: `${areaFill}0)` },
        ],
      },
      priceMark: {
        high: { color: c.text, textFamily: font, textSize: 10 },
        low: { color: c.text, textFamily: font, textSize: 10 },
        last: {
          upColor: c.up,
          downColor: c.down,
          noChangeColor: c.neutral,
          line: { style: 'dashed', dashedValue: [3, 3], size: 1 },
          text: { family: font, size: 11, weight: 600, paddingLeft: 6, paddingRight: 6, paddingTop: 3, paddingBottom: 3, borderRadius: 4 },
        },
      },
      tooltip: {
        showRule: 'follow_cross',
        showType: 'standard',
        title: { show: false },
        legend: { color: c.text, size: 11, family: font, marginLeft: 12, marginTop: 10 },
      },
    },
    indicator: {
      lastValueMark: { show: false },
      tooltip: {
        title: { color: c.textStrong, size: 11, family: font, showName: true, showParams: false },
        legend: { color: c.text, size: 11, family: font, marginLeft: 12 },
      },
      ohlc: { upColor: c.up, downColor: c.down, noChangeColor: c.neutral },
      bars: [{ upColor: c.up, downColor: c.down, noChangeColor: c.neutral }],
    },
    xAxis: {
      axisLine: { color: c.axis },
      tickLine: { color: c.axis },
      tickText: { color: c.text, family: font, size: 10 },
    },
    yAxis: {
      axisLine: { color: c.axis },
      tickLine: { color: c.axis },
      tickText: { color: c.text, family: font, size: 10 },
    },
    separator: { color: c.axis, activeBackgroundColor: overlayFill },
    crosshair: {
      horizontal: {
        line: { color: c.crosshair, style: 'dashed', dashedValue: [4, 4] },
        text: { backgroundColor: c.tag, borderColor: c.tag, color: c.textStrong, family: font, size: 11, borderRadius: 4 },
      },
      vertical: {
        line: { color: c.crosshair, style: 'dashed', dashedValue: [4, 4] },
        text: { backgroundColor: c.tag, borderColor: c.tag, color: c.textStrong, family: font, size: 11, borderRadius: 4 },
      },
    },
    overlay: {
      point: {
        color: c.accent,
        borderColor: theme === 'dark' ? 'rgba(90,185,252,0.35)' : 'rgba(10,110,209,0.3)',
        borderSize: 1,
        radius: 4,
        activeColor: c.accent,
        activeBorderColor: theme === 'dark' ? 'rgba(90,185,252,0.4)' : 'rgba(10,110,209,0.35)',
        activeBorderSize: 3,
        activeRadius: 5,
      },
      line: { color: c.accent, size: 1.5 },
      rect: { color: overlayFill, borderColor: c.accent, borderSize: 1 },
      polygon: { color: overlayFill, borderColor: c.accent },
      text: { color: c.textStrong, family: SANS_FONT, size: 12, backgroundColor: c.tag, borderColor: c.tag, borderRadius: 4 },
    },
  }
}
