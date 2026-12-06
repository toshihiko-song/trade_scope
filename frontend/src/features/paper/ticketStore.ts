/** Order ticket form state; shared so the chart's context menu can prefill it. */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import type { MarginMode, OrderSide, OrderType } from './types'

interface TicketState {
  side: OrderSide
  orderType: OrderType
  price: string
  leverage: number
  marginMode: MarginMode
  sizeMode: 'margin' | 'qty'
  size: string
  slOn: boolean
  tpOn: boolean
  stopLoss: string
  takeProfit: string
  set: (patch: Partial<Omit<TicketState, 'set' | 'prefill'>>) => void
  /** Open the ticket with a side, type and price filled in (e.g. "Buy limit here" on the chart). */
  prefill: (patch: { side: OrderSide; orderType: OrderType; price?: number }) => void
}

export const useTicket = create<TicketState>()(
  persist(
    (set) => ({
      side: 'buy',
      orderType: 'market',
      price: '',
      leverage: 10,
      marginMode: 'isolated',
      sizeMode: 'margin',
      size: '',
      slOn: false,
      tpOn: false,
      stopLoss: '',
      takeProfit: '',
      set: (patch) => set(patch),
      prefill: ({ side, orderType, price }) =>
        set({ side, orderType, price: price === undefined ? '' : String(price), slOn: false, tpOn: false, stopLoss: '', takeProfit: '' }),
    }),
    { name: 'tradescope.ticket', partialize: (s) => ({ leverage: s.leverage, marginMode: s.marginMode, sizeMode: s.sizeMode }) },
  ),
)
