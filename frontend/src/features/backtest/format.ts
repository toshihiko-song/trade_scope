/** Number formatting for the strategy tester. */

const money = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function formatMoney(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  const text = money.format(Math.abs(v))
  if (v < 0) return `−${text}`
  return signed && v > 0 ? `+${text}` : text
}

export function formatPercent(v: number | null | undefined, signed = true): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  const text = `${Math.abs(v).toFixed(2)}%`
  if (v < 0) return `−${text}`
  return signed && v > 0 ? `+${text}` : text
}

export function formatRatio(v: number | null | undefined, digits = 2): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(digits)
}

export function formatQty(v: number): string {
  if (Math.abs(v) >= 1000) return money.format(v)
  return Number(v.toPrecision(6)).toString()
}

/** Signed colour class for a P&L value. */
export function tone(v: number | null | undefined): string {
  if (!v) return 'text-foreground'
  return v > 0 ? 'text-up' : 'text-down'
}
