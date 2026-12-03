import { describe, expect, it } from 'vitest'

import { ALL_TIMEFRAMES } from '@/features/market/api'

import { toPeriod, toTimeframe } from './period'

describe('period mapping', () => {
  it('round-trips every timeframe', () => {
    for (const tf of ALL_TIMEFRAMES) expect(toTimeframe(toPeriod(tf))).toBe(tf)
  })
})
