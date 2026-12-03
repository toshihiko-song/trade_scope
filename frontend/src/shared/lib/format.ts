/** Number formatting helpers for prices, percents and volumes. */

export function inferPrecision(values: number[]): number {
  let max = 0
  for (const v of values.slice(-200)) {
    if (!Number.isFinite(v)) continue
    const s = v.toString()
    if (s.includes('e-')) return Math.min(10, Number(s.split('e-')[1]) + 2)
    const dec = s.split('.')[1]?.length ?? 0
    max = Math.max(max, dec)
  }
  const sample = values.find((v) => Number.isFinite(v) && v !== 0) ?? 1
  const abs = Math.abs(sample)
  const magnitudeMin = abs >= 1 ? 2 : Math.ceil(-Math.log10(abs)) + 3
  // Cap decimals by magnitude so float noise (351.04000854) never widens the price scale.
  const cap = abs >= 1000 ? 2 : abs >= 1 ? 4 : 8
  return Math.min(10, Math.max(magnitudeMin, Math.min(max, cap)))
}

/** Display precision for a symbol: stocks trade in cents, crypto precision is inferred from the data. */
export function pricePrecision(symbol: string, values: number[]): number {
  const isStock = symbol.startsWith('US:') || symbol.startsWith('PSE:')
  const sample = values.find((v) => Number.isFinite(v) && v !== 0)
  if (isStock && sample !== undefined && Math.abs(sample) >= 1) return 2
  return inferPrecision(values)
}

export function formatPrice(value: number | null | undefined, precision?: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const p = precision ?? (Math.abs(value) >= 1000 ? 2 : Math.abs(value) >= 1 ? 2 : Math.abs(value) >= 0.01 ? 4 : 8)
  return value.toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p })
}

export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(2)}%`
}

export function formatCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(value)
}

export function splitSymbol(symbol: string): { prefix: string; ticker: string; base: string; quote: string | null } {
  const i = symbol.indexOf(':')
  const prefix = i >= 0 ? symbol.slice(0, i) : ''
  const ticker = i >= 0 ? symbol.slice(i + 1) : symbol
  const [pair, settle] = ticker.split(':')
  const [base, quote] = pair.split('/')
  return { prefix, ticker, base, quote: quote ?? (settle || null) }
}

export function displaySymbol(symbol: string): string {
  const { ticker } = splitSymbol(symbol)
  const [pair, settle] = ticker.split(':')
  return settle ? `${pair.replace('/', '')}.P` : pair.replace('/', '')
}

export function marketLabel(symbol: string): string {
  const { prefix, ticker } = splitSymbol(symbol)
  if (prefix === 'US') return 'US'
  if (prefix === 'PSE') return 'PSE'
  return `${prefix}${ticker.includes(':') ? ' · Perp' : ''}`
}

export function timeAgo(iso: string | null): string {
  if (!iso) return 'never'
  const diff = (Date.now() - new Date(iso).getTime()) / 1000
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return `${Math.floor(diff / 86400)}d ago`
}
