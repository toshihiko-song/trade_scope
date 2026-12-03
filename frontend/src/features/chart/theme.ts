import type { DeepPartial, Styles } from 'klinecharts'

import type { Theme } from '@/features/workspace/store'

/** Chart palettes. Canvas needs concrete colors, so these mirror the CSS tokens. */
export const PALETTE = {
  dark: {
    up: '#3dd6c0',
    down: '#ff7a8a',
    neutral: '#8b90a0',
    text: '#7c8194',
    textStrong: '#d9dbe4',
    grid: 'rgba(255,255,255,0.035)',
    axis: 'rgba(255,255,255,0.06)',
    crosshair: 'rgba(170,176,200,0.45)',
    tag: '#262a37',
    accent: '#8b7cff',
    accent2: '#c084fc',
    surface: '#151821',
  },
  light: {
    up: '#0f9d8a',
    down: '#e0485f',
    neutral: '#7b8090',
    text: '#6b7080',
    textStrong: '#1d2030',
    grid: 'rgba(20,24,40,0.05)',
    axis: 'rgba(20,24,40,0.08)',
    crosshair: 'rgba(60,66,90,0.35)',
    tag: '#e9ebf2',
    accent: '#5b5bf0',
    accent2: '#9b4df0',
    surface: '#ffffff',
  },
} as const

/** Distinct, harmonious colors for script plots without an explicit color. */
export const SERIES_COLORS = ['#8b7cff', '#3dd6c0', '#f5b14c', '#ff7a8a', '#60a5fa', '#e879f9', '#a3e635', '#fb923c']

export type ChartPalette = (typeof PALETTE)[Theme]

export function chartStyles(theme: Theme, candleType: string): DeepPartial<Styles> {
  const c = PALETTE[theme]
  const font = "'Geist Mono Variable', ui-monospace, monospace"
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
          { offset: 0, color: theme === 'dark' ? 'rgba(139,124,255,0.28)' : 'rgba(91,91,240,0.18)' },
          { offset: 1, color: 'rgba(139,124,255,0)' },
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
    separator: { color: c.axis, activeBackgroundColor: theme === 'dark' ? 'rgba(139,124,255,0.12)' : 'rgba(91,91,240,0.1)' },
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
        borderColor: theme === 'dark' ? 'rgba(139,124,255,0.35)' : 'rgba(91,91,240,0.3)',
        borderSize: 1,
        radius: 4,
        activeColor: c.accent,
        activeBorderColor: theme === 'dark' ? 'rgba(139,124,255,0.4)' : 'rgba(91,91,240,0.35)',
        activeBorderSize: 3,
        activeRadius: 5,
      },
      line: { color: c.accent, size: 1.5 },
      rect: { color: theme === 'dark' ? 'rgba(139,124,255,0.12)' : 'rgba(91,91,240,0.1)', borderColor: c.accent, borderSize: 1 },
      polygon: { color: theme === 'dark' ? 'rgba(139,124,255,0.12)' : 'rgba(91,91,240,0.1)', borderColor: c.accent },
      text: { color: c.textStrong, family: "'Geist Variable', sans-serif", size: 12, backgroundColor: c.tag, borderColor: c.tag, borderRadius: 4 },
    },
  }
}
