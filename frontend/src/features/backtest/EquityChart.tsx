/** Equity curve with buy-and-hold for comparison, and the drawdown underneath. */
import { useId, useMemo } from 'react'
import { Area, AreaChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { PALETTE } from '@/features/chart/theme'
import { useWorkspace } from '@/features/workspace/store'
import { formatCompact } from '@/shared/lib/format'

import type { EquityPoint } from './types'
import { formatMoney, formatPercent } from './format'

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const fullFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

interface Props {
  data: EquityPoint[]
  initial: number
  syncId: string
}

export function EquityChart({ data, initial, syncId }: Props) {
  const theme = useWorkspace((s) => s.theme)
  const c = PALETTE[theme]
  const gid = useId().replace(/:/g, '')
  const last = data.at(-1)
  const up = (last?.equity ?? initial) >= initial
  const lineColor = up ? c.accent : c.down
  const domain = useMemo(() => {
    let lo = Infinity
    let hi = -Infinity
    for (const p of data) {
      lo = Math.min(lo, p.equity, p.buyHold ?? p.equity)
      hi = Math.max(hi, p.equity, p.buyHold ?? p.equity)
    }
    const pad = (hi - lo) * 0.08 || hi * 0.01 || 1
    return [lo - pad, hi + pad]
  }, [data])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-[3]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} syncId={syncId} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
            <defs>
              <linearGradient id={`eq-${gid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={lineColor} stopOpacity={0.32} />
                <stop offset="100%" stopColor={lineColor} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={c.grid} vertical={false} />
            <XAxis dataKey="time" hide />
            <YAxis
              orientation="right"
              domain={domain}
              tickFormatter={(v: number) => formatCompact(v)}
              tick={{ fill: c.text, fontSize: 10, fontFamily: 'Geist Mono Variable, monospace' }}
              axisLine={false}
              tickLine={false}
              width={52}
            />
            <Tooltip content={<EquityTooltip initial={initial} />} cursor={{ stroke: c.crosshair, strokeDasharray: '3 3' }} />
            <Line type="monotone" dataKey="buyHold" stroke={c.neutral} strokeWidth={1.25} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
            <Area
              type="monotone"
              dataKey="equity"
              stroke={lineColor}
              strokeWidth={1.75}
              fill={`url(#eq-${gid})`}
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 0, fill: lineColor }}
              animationDuration={700}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} syncId={syncId} margin={{ top: 2, right: 4, bottom: 0, left: 4 }}>
            <XAxis
              dataKey="time"
              tickFormatter={(t: number) => dateFmt.format(t)}
              tick={{ fill: c.text, fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              minTickGap={48}
            />
            <YAxis
              orientation="right"
              tickFormatter={(v: number) => `${v.toFixed(0)}%`}
              tick={{ fill: c.text, fontSize: 10, fontFamily: 'Geist Mono Variable, monospace' }}
              axisLine={false}
              tickLine={false}
              width={52}
              domain={['dataMin', 0]}
            />
            <Tooltip content={() => null} cursor={{ stroke: c.crosshair, strokeDasharray: '3 3' }} />
            <Area type="monotone" dataKey="drawdown" stroke={c.down} strokeWidth={1} fill={c.down} fillOpacity={0.18} dot={false} animationDuration={700} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

interface TooltipProps {
  active?: boolean
  payload?: { payload: EquityPoint }[]
  initial: number
}

function EquityTooltip({ active, payload, initial }: TooltipProps) {
  const p = active ? payload?.[0]?.payload : undefined
  if (!p) return null
  return (
    <div className="panel rounded-lg bg-elevated/95 px-3 py-2 text-[11px] shadow-xl backdrop-blur">
      <p className="mb-1 text-subtle">{fullFmt.format(p.time)}</p>
      <Row label="Equity" value={formatMoney(p.equity)} sub={formatPercent((p.equity / initial - 1) * 100)} positive={p.equity >= initial} />
      {p.buyHold !== null && <Row label="Buy & hold" value={formatMoney(p.buyHold)} sub={formatPercent((p.buyHold / initial - 1) * 100)} muted />}
      <Row label="Drawdown" value={formatPercent(p.drawdown)} negative={p.drawdown < 0} />
    </div>
  )
}

function Row({ label, value, sub, positive, negative, muted }: { label: string; value: string; sub?: string; positive?: boolean; negative?: boolean; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <span className="text-muted">{label}</span>
      <span className={'tabular font-mono ' + (muted ? 'text-muted' : positive ? 'text-up' : negative ? 'text-down' : 'text-foreground')}>
        {value}
        {sub && <span className="ml-1.5 opacity-70">{sub}</span>}
      </span>
    </div>
  )
}
