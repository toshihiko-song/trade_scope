/** Drawing look (color, thickness, dash) ⇄ KLineChart overlay styles. */
import type { DeepPartial, Overlay, OverlayStyle } from 'klinecharts'

import type { DrawingStyle, LineDash } from '@/features/workspace/store'

/** Swatches offered in the style bar. */
export const DRAWING_COLORS = [
  '#8b7cff', '#60a5fa', '#22d3ee', '#3dd6c0', '#a3e635', '#facc15',
  '#fb923c', '#ff7a8a', '#e879f9', '#f4f4f5', '#9ca3af', '#18181b',
]

export const LINE_WIDTHS = [1, 1.5, 2.5, 4]

/** Drawings that are mostly a label: the color fills the label instead of tinting its text. */
const LABELS = new Set(['textNote', 'simpleAnnotation'])

const DASH: Record<LineDash, number[]> = { solid: [], dashed: [6, 4], dotted: [1.5, 3] }

export function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

/** Readable text color on top of `hex`. */
export function contrastText(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#ffffff'
  const n = parseInt(m[1], 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.6 ? '#111318' : '#ffffff'
}

/** Overlay styles for a drawing. A null color leaves the theme's colors in place. */
export function overlayStyles(kind: string, { color, width, dash }: DrawingStyle): DeepPartial<OverlayStyle> {
  const lineType = dash === 'solid' ? 'solid' : 'dashed'
  const styles: DeepPartial<OverlayStyle> = {
    line: { size: width, style: lineType, dashedValue: DASH[dash] },
    polygon: { borderSize: width, borderStyle: lineType, borderDashedValue: DASH[dash] },
    rect: { borderSize: width, borderStyle: lineType, borderDashedValue: DASH[dash] },
  }
  if (!color) return styles
  return {
    ...styles,
    line: { ...styles.line, color },
    polygon: { ...styles.polygon, color: withAlpha(color, 0.14), borderColor: color },
    rect: { ...styles.rect, color: withAlpha(color, 0.14), borderColor: color },
    point: { color, activeColor: color, borderColor: withAlpha(color, 0.35), activeBorderColor: withAlpha(color, 0.4) },
    text: LABELS.has(kind) ? { color: contrastText(color), backgroundColor: color, borderColor: color } : { color },
  }
}

/** The style a drawing currently has, read back from its overlay styles. */
export function readStyle(o: Pick<Overlay, 'name' | 'styles'>): DrawingStyle {
  const s = (o.styles ?? {}) as DeepPartial<OverlayStyle>
  const color = (LABELS.has(o.name) ? (s.text?.backgroundColor as string | undefined) : s.line?.color) ?? null
  const dashed = s.line?.style === 'dashed'
  const dotted = dashed && (s.line?.dashedValue?.[0] ?? 0) < 3
  return { color, width: s.line?.size ?? 1.5, dash: dotted ? 'dotted' : dashed ? 'dashed' : 'solid' }
}
