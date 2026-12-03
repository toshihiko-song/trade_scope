/** Detailed statistics, split into all / long / short trades. */
import { cn } from '@/shared/lib/utils'

import { formatMoney, formatPercent, formatRatio, tone } from './format'
import type { BacktestSummary, TradeStats } from './types'

type Row = [label: string, value: (s: TradeStats) => string, color?: (s: TradeStats) => string]

const ROWS: Row[] = [
  ['Net profit', (s) => `${formatMoney(s.netProfit, true)}  ${formatPercent(s.netProfitPercent)}`, (s) => tone(s.netProfit)],
  ['Gross profit', (s) => formatMoney(s.grossProfit)],
  ['Gross loss', (s) => formatMoney(-s.grossLoss)],
  ['Profit factor', (s) => formatRatio(s.profitFactor, 3)],
  ['Commission paid', (s) => formatMoney(s.commission)],
  ['Total closed trades', (s) => String(s.totalTrades)],
  ['Winning / losing', (s) => `${s.winningTrades} / ${s.losingTrades}`],
  ['Percent profitable', (s) => formatPercent(s.percentProfitable, false)],
  ['Avg trade', (s) => `${formatMoney(s.avgTrade, true)}  ${formatPercent(s.avgTradePercent)}`, (s) => tone(s.avgTrade)],
  ['Avg winning trade', (s) => formatMoney(s.avgWin)],
  ['Avg losing trade', (s) => (s.avgLoss === null ? '—' : formatMoney(-s.avgLoss))],
  ['Ratio avg win / avg loss', (s) => formatRatio(s.ratioAvgWinLoss, 3)],
  ['Largest winning trade', (s) => `${formatMoney(s.largestWin)}  ${formatPercent(s.largestWinPercent)}`],
  ['Largest losing trade', (s) => `${formatMoney(s.largestLoss)}  ${formatPercent(s.largestLossPercent)}`],
  ['Avg bars in trade', (s) => formatRatio(s.avgBarsInTrade, 1)],
  ['Avg bars in winners', (s) => formatRatio(s.avgBarsInWinning, 1)],
  ['Avg bars in losers', (s) => formatRatio(s.avgBarsInLosing, 1)],
  ['Max consecutive wins', (s) => String(s.maxConsecutiveWins)],
  ['Max consecutive losses', (s) => String(s.maxConsecutiveLosses)],
]

export function PerformanceTable({ summary }: { summary: BacktestSummary }) {
  const cols: [string, TradeStats][] = [
    ['All', summary.all],
    ['Long', summary.long],
    ['Short', summary.short],
  ]
  return (
    <div className="h-full overflow-auto px-4 pb-4">
      <table className="w-full text-[12px]">
        <thead className="sticky top-0 bg-surface">
          <tr className="text-[10px] tracking-wider text-subtle uppercase">
            <th className="py-2 text-left font-semibold">Metric</th>
            {cols.map(([c]) => (
              <th key={c} className="py-2 text-right font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([label, value, color]) => (
            <tr key={label} className="border-t border-border/50">
              <td className="py-1.5 text-muted">{label}</td>
              {cols.map(([c, s]) => (
                <td key={c} className={cn('tabular py-1.5 text-right font-mono whitespace-pre', color?.(s))}>
                  {value(s)}
                </td>
              ))}
            </tr>
          ))}
          <tr className="border-t border-border/50">
            <td className="py-1.5 text-muted">Max drawdown</td>
            <td className="tabular py-1.5 text-right font-mono whitespace-pre text-down" colSpan={3}>
              {formatMoney(-summary.maxDrawdown)}  {formatPercent(-summary.maxDrawdownPercent)}
            </td>
          </tr>
          <tr className="border-t border-border/50">
            <td className="py-1.5 text-muted">Max run-up</td>
            <td className="tabular py-1.5 text-right font-mono" colSpan={3}>
              {formatMoney(summary.maxRunup)}
            </td>
          </tr>
          <tr className="border-t border-border/50">
            <td className="py-1.5 text-muted">Sharpe / Sortino (monthly)</td>
            <td className="tabular py-1.5 text-right font-mono" colSpan={3}>
              {formatRatio(summary.sharpe, 3)} / {formatRatio(summary.sortino, 3)}
            </td>
          </tr>
          <tr className="border-t border-border/50">
            <td className="py-1.5 text-muted">Buy &amp; hold return</td>
            <td className={cn('tabular py-1.5 text-right font-mono whitespace-pre', tone(summary.buyHoldReturn))} colSpan={3}>
              {formatMoney(summary.buyHoldReturn, true)}  {formatPercent(summary.buyHoldReturnPercent)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}
