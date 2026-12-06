/** Paper trading API types (mirror backend/app/features/paper/schemas.py). */

export type OrderSide = 'buy' | 'sell'
export type OrderType = 'market' | 'limit' | 'stop'
export type PositionSide = 'long' | 'short'
export type ExitReason = 'manual' | 'stop_loss' | 'take_profit' | 'liquidation'
export type MarginMode = 'isolated' | 'cross'

export interface PaperAccount {
  initialBalance: number
  balance: number
  feeRate: number
  usedMargin: number
  reservedMargin: number
  available: number
  realizedPnl: number
  openPositions: number
  pendingOrders: number
  resetAt: string
}

export interface OrderInput {
  symbol: string
  side: OrderSide
  orderType: OrderType
  quantity: number
  price?: number | null
  leverage: number
  marginMode: MarginMode
  stopLoss?: number | null
  takeProfit?: number | null
  note?: string
}

export interface PaperOrder extends Required<Omit<OrderInput, 'price' | 'stopLoss' | 'takeProfit'>> {
  id: number
  price: number | null
  stopLoss: number | null
  takeProfit: number | null
  status: 'pending' | 'filled' | 'canceled' | 'rejected'
  fillPrice: number | null
  filledAt: string | null
  positionId: number | null
  rejectReason: string | null
  createdAt: string
}

export interface PaperPosition {
  id: number
  symbol: string
  side: PositionSide
  quantity: number
  entryPrice: number
  leverage: number
  marginMode: MarginMode
  margin: number
  entryFee: number
  /** Isolated: fixed. Cross: the server's estimate (the UI re-estimates it from live prices). */
  liquidationPrice: number | null
  stopLoss: number | null
  takeProfit: number | null
  note: string
  openedAt: string
  markPrice: number | null
  unrealizedPnl: number | null
}

export interface PaperTrade {
  id: number
  positionId: number
  symbol: string
  side: PositionSide
  quantity: number
  entryPrice: number
  exitPrice: number
  leverage: number
  marginMode: MarginMode
  margin: number
  grossPnl: number
  fees: number
  netPnl: number
  reason: ExitReason
  note: string
  openedAt: string
  closedAt: string
}
