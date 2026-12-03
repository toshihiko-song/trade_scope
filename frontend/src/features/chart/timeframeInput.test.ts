import { describe, expect, it } from 'vitest'

import { parseTimeframe, suggestTimeframes } from './timeframeInput'

describe('parseTimeframe', () => {
  it('reads bare numbers as minutes', () => {
    expect(parseTimeframe('15')).toBe('15m')
    expect(parseTimeframe('60')).toBe('1h')
    expect(parseTimeframe('240')).toBe('4h')
    expect(parseTimeframe('1440')).toBe('1d')
  })

  it('accepts units in any case', () => {
    expect(parseTimeframe('4h')).toBe('4h')
    expect(parseTimeframe('4H')).toBe('4h')
    expect(parseTimeframe('1D')).toBe('1d')
    expect(parseTimeframe('1w')).toBe('1w')
    expect(parseTimeframe(' 5 m ')).toBe('5m')
  })

  it('rejects unsupported or malformed input', () => {
    expect(parseTimeframe('7')).toBeNull()
    expect(parseTimeframe('3h')).toBeNull()
    expect(parseTimeframe('h')).toBeNull()
    expect(parseTimeframe('')).toBeNull()
  })
})

describe('suggestTimeframes', () => {
  it('puts the exact match first', () => {
    expect(suggestTimeframes('1')).toEqual(['1m', '15m', '1h', '2h', '1d', '1w'])
    expect(suggestTimeframes('24')).toEqual(['4h'])
    expect(suggestTimeframes('4h')).toEqual(['4h'])
  })
})
