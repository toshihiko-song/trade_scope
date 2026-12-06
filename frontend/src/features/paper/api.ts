import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { toast } from 'sonner'

import { useQuotes } from '@/features/market/api'
import { useWorkspace } from '@/features/workspace/store'
import { api } from '@/shared/lib/api'
import { realtime } from '@/shared/lib/realtime'

import { crossLiquidationPrice, maintenanceRate, unrealizedPnl } from './calc'
import type { OrderInput, PaperAccount, PaperOrder, PaperPosition, PaperTrade } from './types'

const ROOT = ['paper']
const KEYS = {
  account: [...ROOT, 'account'],
  positions: [...ROOT, 'positions'],
  orders: [...ROOT, 'orders'],
  trades: [...ROOT, 'trades'],
}

export const usePaperAccount = () => useQuery({ queryKey: KEYS.account, queryFn: () => api.get<PaperAccount>('/paper/account') })
export const usePaperPositions = () => useQuery({ queryKey: KEYS.positions, queryFn: () => api.get<PaperPosition[]>('/paper/positions') })
export const usePaperOrders = () => useQuery({ queryKey: KEYS.orders, queryFn: () => api.get<PaperOrder[]>('/paper/orders') })
export const usePaperTrades = () =>
  useQuery({ queryKey: KEYS.trades, queryFn: () => api.get<PaperTrade[]>('/paper/trades', { limit: 5000 }) })

function useInvalidating<TArgs, TOut>(fn: (args: TArgs) => Promise<TOut>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ queryKey: ROOT }) })
}

export const usePlaceOrder = () => useInvalidating((body: OrderInput) => api.post<PaperOrder>('/paper/orders', body))
export const useCancelOrder = () => useInvalidating((id: number) => api.delete<void>(`/paper/orders/${id}`))
export const useClosePosition = () =>
  useInvalidating(({ id, quantity }: { id: number; quantity?: number }) =>
    api.post<PaperTrade>(`/paper/positions/${id}/close`, quantity ? { quantity } : {}),
  )
export const useCloseAll = () => useInvalidating((symbol?: string) => api.post<PaperTrade[]>('/paper/positions/close-all', {}, { symbol }))
export const useUpdatePosition = () =>
  useInvalidating(({ id, ...patch }: { id: number; stopLoss?: number | null; takeProfit?: number | null; note?: string }) =>
    api.patch<PaperPosition>(`/paper/positions/${id}`, patch),
  )
export const useUpdateTrade = () =>
  useInvalidating(({ id, note }: { id: number; note: string }) => api.patch<PaperTrade>(`/paper/trades/${id}`, { note }))
export const useResetAccount = () =>
  useInvalidating((body: { initialBalance: number; feeRate?: number }) => api.post<PaperAccount>('/paper/account/reset', body))

/** Refresh paper data when the server reports a change, and toast fills the engine made. */
export function usePaperEvents() {
  const qc = useQueryClient()
  useEffect(
    () =>
      realtime.onEvent((event) => {
        if (event.type === 'paper_changed') void qc.invalidateQueries({ queryKey: ROOT })
        if (event.type === 'paper_fill') {
          const symbol = event.symbol as string
          const kind = event.kind as string
          const pnl = event.pnl as number | null
          const show = kind === 'liquidation' || kind === 'order_rejected' || (pnl !== null && pnl < 0) ? toast.error : toast.success
          show(
            { order_filled: 'Order filled', order_rejected: 'Order rejected', stop_loss: 'Stop loss hit', take_profit: 'Take profit hit', liquidation: 'Position liquidated' }[kind] ??
              'Paper trade',
            {
              description: event.message as string,
              duration: 10_000,
              action: { label: 'Open chart', onClick: () => useWorkspace.getState().setSymbol(symbol) },
            },
          )
        }
      }),
    [qc],
  )
}

export interface LivePosition extends PaperPosition {
  mark: number | null
  pnl: number | null
  /** Return on margin, %. */
  roe: number | null
  /** Liquidation price: fixed for isolated, re-estimated from live prices for cross. */
  liq: number | null
}

/** What the cross-margin account looks like right now, for estimating new and open positions. */
export interface CrossState {
  /** Balance not tied to isolated margins or pending orders. */
  pool: number
  /** Σ live unrealized P&L of cross positions. */
  pnl: number
  /** Σ maintenance margin of cross positions. */
  maintenance: number
}

/** Open positions priced from live quotes, plus account equity and the cross-margin state. */
export function useLivePositions() {
  const { data: positions = [] } = usePaperPositions()
  const { data: account } = usePaperAccount()
  const symbols = useMemo(() => [...new Set(positions.map((p) => p.symbol))].sort(), [positions])
  const quotes = useQuotes(symbols)
  return useMemo(() => {
    const priced = positions.map((p) => {
      const mark = quotes[p.symbol]?.last ?? p.markPrice
      const pnl = mark ? unrealizedPnl(p, mark) : p.unrealizedPnl
      return { ...p, mark, pnl, roe: pnl === null ? null : (pnl / p.margin) * 100, liq: p.liquidationPrice }
    })
    const cross = priced.filter((p) => p.marginMode === 'cross')
    const isolatedMargin = priced.filter((p) => p.marginMode !== 'cross').reduce((s, p) => s + p.margin, 0)
    const crossState: CrossState = {
      pool: account ? account.balance - isolatedMargin - account.reservedMargin : 0,
      pnl: cross.reduce((s, p) => s + (p.pnl ?? 0), 0),
      maintenance: cross.reduce((s, p) => s + p.quantity * p.entryPrice * maintenanceRate(p.leverage), 0),
    }
    const live: LivePosition[] = priced.map((p) =>
      p.marginMode === 'cross' && account
        ? { ...p, liq: crossLiquidationPrice(p.side, p.entryPrice, p.quantity, crossState.pool + crossState.pnl - (p.pnl ?? 0) - crossState.maintenance) }
        : p,
    )
    const unrealized = live.reduce((sum, p) => sum + (p.pnl ?? 0), 0)
    const equity = account ? account.balance + unrealized : null
    return { positions: live, account, unrealized, equity, cross: crossState }
  }, [positions, quotes, account])
}
