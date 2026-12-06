import { describe, expect, it } from 'vitest'

import { bracketError, crossLiquidationPrice, defaultBracket, formatDuration, LEVERAGE_STEPS, leverageStep, liquidationPrice, marginForBudget, previewOrder, roundQty, unrealizedPnl } from './calc'

describe('paper trading math', () => {
  it('matches the backend liquidation formula', () => {
    expect(liquidationPrice('long', 100, 10)).toBeCloseTo(90.5)
    expect(liquidationPrice('short', 100, 10)).toBeCloseTo(109.5)
    expect(liquidationPrice('buy', 100, 1)).toBeCloseTo(0.5)
    // Maintenance shrinks with leverage, so 500× still sits below entry (0.1% away).
    expect(liquidationPrice('long', 100, 500)).toBeCloseTo(99.9)
    expect(liquidationPrice('short', 100, 500)).toBeCloseTo(100.1)
  })

  it('estimates cross liquidation from the room left in the account', () => {
    expect(crossLiquidationPrice('long', 100, 10, 200)).toBeCloseTo(80)
    expect(crossLiquidationPrice('short', 100, 10, 200)).toBeCloseTo(120)
    expect(crossLiquidationPrice('long', 100, 1, 5000)).toBeNull() // would need a negative price
  })

  it('cross losses are not capped at the margin', () => {
    const p = { side: 'long' as const, entryPrice: 100, quantity: 1, margin: 10, marginMode: 'cross' as const }
    expect(unrealizedPnl(p, 50)).toBeCloseTo(-50)
  })

  it('maps leverage onto slider steps from 1× to 500×', () => {
    expect(LEVERAGE_STEPS[0]).toBe(1)
    expect(LEVERAGE_STEPS.at(-1)).toBe(500)
    expect(LEVERAGE_STEPS[leverageStep(125)]).toBe(125)
    expect(LEVERAGE_STEPS[leverageStep(23)]).toBe(25)
  })

  it('sizes from margin or quantity', () => {
    const byMargin = previewOrder({ side: 'buy', price: 50, leverage: 10, feeRate: 0.001, size: 100, sizeMode: 'margin' })!
    expect(byMargin.quantity).toBeCloseTo(20)
    expect(byMargin.notional).toBeCloseTo(1000)
    expect(byMargin.fee).toBeCloseTo(1)
    const byQty = previewOrder({ side: 'sell', price: 50, leverage: 5, feeRate: 0, size: 2, sizeMode: 'qty' })!
    expect(byQty.margin).toBeCloseTo(20)
    expect(previewOrder({ side: 'buy', price: 0, leverage: 5, feeRate: 0, size: 2, sizeMode: 'qty' })).toBeNull()
  })

  it('caps unrealized loss at the margin', () => {
    const p = { side: 'long' as const, entryPrice: 100, quantity: 1, margin: 10 }
    expect(unrealizedPnl(p, 105)).toBeCloseTo(5)
    expect(unrealizedPnl(p, 50)).toBe(-10)
    expect(unrealizedPnl({ ...p, side: 'short' }, 95)).toBeCloseTo(5)
  })

  it('fits margin plus fee into a budget', () => {
    const m = marginForBudget(101, 10, 0.001)
    expect(m + m * 10 * 0.001).toBeCloseTo(101)
  })

  it('rounds and formats', () => {
    expect(roundQty(0.123456789)).toBe(0.123456)
    expect(roundQty(12345.678)).toBe(12345.6)
    expect(formatDuration(90)).toBe('2m')
    expect(formatDuration(7200)).toBe('2.0h')
  })

  it('validates stops and targets against the current price', () => {
    expect(bracketError('long', 'stopLoss', 95, 100)).toBeNull()
    expect(bracketError('long', 'stopLoss', 101, 100)).toMatch(/below/)
    expect(bracketError('short', 'takeProfit', 105, 100)).toMatch(/below/)
    expect(bracketError('short', 'stopLoss', null, 100)).toBeNull()
    expect(defaultBracket('long', 'stopLoss', 100, 90)).toBeCloseTo(88.2)
    expect(defaultBracket('short', 'takeProfit', 100, 110)).toBeCloseTo(96)
    expect(bracketError('long', 'stopLoss', defaultBracket('long', 'stopLoss', 100, 90), 90)).toBeNull()
  })
})
