import { describe, expect, it } from 'vitest'

import { displaySymbol, formatPct, formatPrice, inferPrecision, marketLabel, pricePrecision, splitSymbol, timeAgo } from './format'

describe('symbols', () => {
  it('splits exchange-prefixed spot and perp symbols', () => {
    expect(splitSymbol('MEXC:BTC/USDT')).toEqual({ prefix: 'MEXC', ticker: 'BTC/USDT', base: 'BTC', quote: 'USDT' })
    expect(splitSymbol('MEXC:ETH/USDT:USDT')).toMatchObject({ prefix: 'MEXC', base: 'ETH', quote: 'USDT' })
    expect(splitSymbol('US:AAPL')).toMatchObject({ prefix: 'US', base: 'AAPL', quote: null })
  })

  it('renders display names', () => {
    expect(displaySymbol('MEXC:BTC/USDT')).toBe('BTCUSDT')
    expect(displaySymbol('MEXC:BTC/USDT:USDT')).toBe('BTCUSDT.P')
    expect(displaySymbol('PSE:JFC')).toBe('JFC')
  })

  it('labels markets', () => {
    expect(marketLabel('US:AAPL')).toBe('US')
    expect(marketLabel('PSE:JFC')).toBe('PSE')
    expect(marketLabel('MEXC:BTC/USDT:USDT')).toBe('MEXC · Perp')
  })
})

describe('numbers', () => {
  it('formats prices and percents', () => {
    expect(formatPrice(65432.1)).toBe('65,432.10')
    expect(formatPrice(0.00001234)).toBe('0.00001234')
    expect(formatPrice(null)).toBe('—')
    expect(formatPct(1.234)).toBe('+1.23%')
    expect(formatPct(-0.5)).toBe('-0.50%')
  })

  it('infers a sensible precision', () => {
    expect(inferPrecision([65000.5, 65001.25])).toBe(2)
    expect(inferPrecision([0.000123, 0.0001245])).toBeGreaterThanOrEqual(7)
    expect(inferPrecision([1.2345, 1.2])).toBe(4)
    expect(inferPrecision([351.04000854, 350.5])).toBe(4)
    expect(inferPrecision([65000.123456])).toBe(2)
  })

  it('uses cents for stocks and inferred precision for crypto', () => {
    expect(pricePrecision('US:AAPL', [351.845, 351.04])).toBe(2)
    expect(pricePrecision('PSE:JFC', [147.1])).toBe(2)
    expect(pricePrecision('US:SNDL', [0.4567])).toBe(4)
    expect(pricePrecision('MEXC:XRP/USDT', [0.9337, 0.9341])).toBe(4)
  })

  it('describes elapsed time', () => {
    expect(timeAgo(null)).toBe('never')
    expect(timeAgo(new Date(Date.now() - 5 * 60_000).toISOString())).toBe('5m ago')
  })
})
