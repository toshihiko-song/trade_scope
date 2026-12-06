/** Bottom-dock "Paper trading" tab: positions, orders, history and the stats dashboard. */
import { LayoutDashboard } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { toast } from 'sonner'

import { formatMoney, tone } from '@/features/backtest/format'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'

import { useCloseAll, useLivePositions, usePaperOrders, usePaperTrades } from './api'
import { HistoryTable } from './HistoryTable'
import { useJournal } from './journalStore'
import { OrdersTable, PositionsTable } from './PositionsTable'

type Tab = 'positions' | 'orders' | 'history'

export default function TradingDock() {
  const [tab, setTab] = useState<Tab>('positions')
  const { positions, unrealized, equity } = useLivePositions()
  const { data: orders = [] } = usePaperOrders()
  const { data: trades = [] } = usePaperTrades()
  const closeAll = useCloseAll()

  const tabs: [Tab, string][] = [
    ['positions', `Positions · ${positions.length}`],
    ['orders', `Orders · ${orders.length}`],
    ['history', 'History'],
  ]

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto px-2 pt-2 pb-1 sm:px-3">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cn(
              'relative h-7 shrink-0 rounded-sm px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors duration-150',
              tab === id ? 'text-foreground' : 'text-muted hover:text-foreground',
            )}
          >
            {tab === id && <motion.span layoutId="paper-tab" className="absolute inset-0 rounded-sm bg-surface-2" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
            <span className="relative">{label}</span>
          </button>
        ))}
        <div className="flex-1" />
        <span className="mr-2 hidden whitespace-nowrap text-[11px] text-subtle lg:inline">
          Equity <span className="tabular font-mono text-foreground">{formatMoney(equity)}</span> · uPnL{' '}
          <span className={cn('tabular font-mono', tone(unrealized))}>{formatMoney(unrealized, true)}</span>
        </span>
        <Button size="sm" variant="secondary" className="h-7 text-[11px]" onClick={() => useJournal.getState().setOpen(true)}>
          <LayoutDashboard className="size-3.5" /> Dashboard
        </Button>
        {tab === 'positions' && positions.length > 0 && (
          <Button
            size="sm"
            variant="danger"
            className="h-7 text-[11px]"
            disabled={closeAll.isPending}
            onClick={() =>
              closeAll.mutate(undefined, {
                onSuccess: (ts) => toast.success(`Closed ${ts.length} position${ts.length === 1 ? '' : 's'}`, { description: `P&L ${formatMoney(ts.reduce((s, t) => s + t.netPnl, 0), true)}` }),
                onError: (e) => toast.error('Close all failed', { description: e.message }),
              })
            }
          >
            Close all
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {tab === 'positions' && <PositionsTable positions={positions} />}
        {tab === 'orders' && <OrdersTable orders={orders} />}
        {tab === 'history' && <HistoryTable trades={trades} />}
      </div>
    </div>
  )
}
