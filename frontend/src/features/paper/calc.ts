/** Paper trading math, matching the backend rules (isolated margin, fees on notional). */
import type { ExitReason, MarginMode, OrderSide, PositionSide } from './types'

export const BASE_MMR = 0.005
export const MAX_LEVERAGE = 500

/** Maintenance margin rate: shrinks with leverage like exchange tiers, so 500× is not liquidated at once. */
export const maintenanceRate = (leverage: number) => Math.min(BASE_MMR, 0.5 / leverage)

/** Leverage slider stops: fine steps at low leverage, coarser higher up. */
export const LEVERAGE_STEPS = [
  ...Array.from({ length: 10 }, (_, i) => i + 1),
  ...Array.from({ length: 18 }, (_, i) => 15 + i * 5),
  ...Array.from({ length: 16 }, (_, i) => 125 + i * 25),
]

export function leverageStep(leverage: number): number {
  let best = 0
  LEVERAGE_STEPS.forEach((v, i) => {
    if (Math.abs(v - leverage) < Math.abs(LEVERAGE_STEPS[best] - leverage)) best = i
  })
  return best
}

export const dir = (side: OrderSide | PositionSide) => (side === 'buy' || side === 'long' ? 1 : -1)

/** Isolated-margin liquidation price. */
export function liquidationPrice(side: OrderSide | PositionSide, entry: number, leverage: number): number {
  const mmr = maintenanceRate(leverage)
  return dir(side) > 0 ? Math.max(0, entry * (1 - 1 / leverage + mmr)) : entry * (1 + 1 / leverage - mmr)
}

/**
 * Cross-margin liquidation estimate for one position: the price at which it would lose `room`
 * (the cross pool plus the other cross positions' P&L, less total maintenance). Null if never.
 */
export function crossLiquidationPrice(side: OrderSide | PositionSide, entry: number, quantity: number, room: number): number | null {
  if (!(quantity > 0)) return null
  const price = entry - (room / quantity) * dir(side)
  return price > 0 ? price : null
}

/** Unrealized P&L at `mark`; isolated margin caps the loss at the margin, cross does not. */
export function unrealizedPnl(
  p: { side: PositionSide; entryPrice: number; quantity: number; margin: number; marginMode?: MarginMode },
  mark: number,
): number {
  const pnl = (mark - p.entryPrice) * p.quantity * dir(p.side)
  return p.marginMode === 'cross' ? pnl : Math.max(pnl, -p.margin)
}

/** P&L if `quantity` entered at `entry` exits at `exit`, before fees. */
export function pnlAt(side: OrderSide | PositionSide, entry: number, exit: number, quantity: number): number {
  return (exit - entry) * quantity * dir(side)
}

export interface OrderPreview {
  quantity: number
  notional: number
  margin: number
  fee: number
  cost: number
  liquidation: number
}

/** Size an order from either the margin to commit or a base-asset quantity. */
export function previewOrder(opts: {
  side: OrderSide
  price: number
  leverage: number
  feeRate: number
  size: number
  sizeMode: 'margin' | 'qty'
}): OrderPreview | null {
  const { side, price, leverage, feeRate, size, sizeMode } = opts
  if (!(price > 0) || !(size > 0) || !(leverage >= 1)) return null
  const quantity = sizeMode === 'qty' ? size : (size * leverage) / price
  const notional = quantity * price
  const margin = notional / leverage
  const fee = notional * feeRate
  return { quantity, notional, margin, fee, cost: margin + fee, liquidation: liquidationPrice(side, price, leverage) }
}

/** Margin that, with its entry fee, uses `budget` exactly. */
export function marginForBudget(budget: number, leverage: number, feeRate: number): number {
  return budget / (1 + leverage * feeRate)
}

/** Round a quantity down to something sensible for display and submission. */
export function roundQty(q: number): number {
  if (!Number.isFinite(q) || q <= 0) return 0
  const digits = Math.max(0, 6 - Math.ceil(Math.log10(q)))
  const f = 10 ** Math.min(digits, 10)
  return Math.floor(q * f) / f
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—'
  if (seconds < 60) return `${Math.round(seconds)}s`
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)}h`
  return `${(seconds / 86400).toFixed(1)}d`
}

/** How a trade ended, with the badge style used in history and stats. */
export const REASON: Record<ExitReason, { label: string; cls: string }> = {
  manual: { label: 'Manual', cls: 'bg-surface-2 text-muted' },
  stop_loss: { label: 'Stop loss', cls: 'bg-down/12 text-down' },
  take_profit: { label: 'Take profit', cls: 'bg-up/12 text-up' },
  liquidation: { label: 'Liquidated', cls: 'bg-warn/15 text-warn' },
}


/**
 * Why a stop or target can't go at `value` (null when it can). Same rule as the server: a stop
 * sits on the losing side of the current price, a target on the winning side.
 */
export function bracketError(side: PositionSide, which: 'stopLoss' | 'takeProfit', value: number | null, mark: number): string | null {
  if (value === null) return null
  if (!Number.isFinite(value) || value <= 0) return 'Enter a price above zero'
  const long = side === 'long'
  if (which === 'stopLoss' && (long ? value >= mark : value <= mark)) return `A ${side}'s stop must be ${long ? 'below' : 'above'} the current price`
  if (which === 'takeProfit' && (long ? value <= mark : value >= mark)) return `A ${side}'s target must be ${long ? 'above' : 'below'} the current price`
  return null
}

/** A starting stop (2%) or target (4%) beyond whichever of entry and the current price is safer. */
export function defaultBracket(side: PositionSide, which: 'stopLoss' | 'takeProfit', entry: number, mark: number): number {
  const long = side === 'long'
  if (which === 'stopLoss') return long ? Math.min(entry, mark) * 0.98 : Math.max(entry, mark) * 1.02
  return long ? Math.max(entry, mark) * 1.04 : Math.min(entry, mark) * 0.96
}
