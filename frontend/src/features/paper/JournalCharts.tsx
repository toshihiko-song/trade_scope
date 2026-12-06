/** Charts for the trading dashboard. P&L is diverging: up colour above zero, down colour below. */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { formatMoney, tone } from '@/features/backtest/format'
import { PALETTE } from '@/features/chart/theme'
import { useWorkspace } from '@/features/workspace/store'
import { formatCompact } from '@/shared/lib/format'
import { cn } from '@/shared/lib/utils'

import { type Bucket, dayKey, type JournalStats } from './journal'

const MONO = { fontSize: 10, fontFamily: 'Geist Mono Variable, monospace' }

function usePalette() {
  return PALETTE[useWorkspace((s) => s.theme)]
}

/** Rounded at the data end, square on the zero baseline. */
const radius = (v: number) => (v >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4]) as unknown as number

function TipBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="panel rounded-lg bg-elevated/95 px-3 py-2 text-[11px] shadow-xl">
      <p className="mb-0.5 font-medium">{title}</p>
      {children}
    </div>
  )
}

/** Net P&L per bucket (weekday, hour, leverage…), with trades and win rate on hover. */
export function BucketBars({ data, interval }: { data: Bucket[]; interval?: number }) {
  const c = usePalette()
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 4 }} barCategoryGap="18%">
        <XAxis dataKey="label" tick={{ fill: c.text, fontSize: 10 }} axisLine={false} tickLine={false} interval={interval ?? 0} />
        <YAxis orientation="right" tickFormatter={(v: number) => formatCompact(v)} tick={{ fill: c.text, ...MONO }} axisLine={false} tickLine={false} width={44} />
        <ReferenceLine y={0} stroke={c.axis} />
        <Tooltip
          cursor={{ fill: c.grid }}
          content={({ active, payload }) => {
            const b = active ? (payload?.[0]?.payload as Bucket | undefined) : undefined
            if (!b) return null
            return (
              <TipBox title={b.label}>
                <p className={cn('tabular font-mono', tone(b.net))}>{formatMoney(b.net, true)}</p>
                <p className="text-muted">
                  {b.trades} trade{b.trades === 1 ? '' : 's'}
                  {b.winRate !== null && ` · ${b.winRate.toFixed(0)}% won`}
                </p>
              </TipBox>
            )
          }}
        />
        <Bar dataKey="net" maxBarSize={26} isAnimationActive={false}>
          {data.map((b) => (
            <Cell key={b.key} fill={b.net >= 0 ? c.up : c.down} radius={radius(b.net)} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/** How many trades landed in each P&L range. */
export function DistributionChart({ bins }: { bins: JournalStats['distribution'] }) {
  const c = usePalette()
  const data = bins.map((b) => ({ ...b, mid: (b.from + b.to) / 2, label: formatCompact(b.from) }))
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 4 }} barCategoryGap={2}>
        <XAxis dataKey="label" tick={{ fill: c.text, ...MONO }} axisLine={false} tickLine={false} minTickGap={16} />
        <YAxis orientation="right" allowDecimals={false} tick={{ fill: c.text, ...MONO }} axisLine={false} tickLine={false} width={28} />
        <Tooltip
          cursor={{ fill: c.grid }}
          content={({ active, payload }) => {
            const b = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined
            if (!b) return null
            return (
              <TipBox title={`${formatMoney(b.from, true)} to ${formatMoney(b.to, true)}`}>
                <p className="text-muted">
                  {b.count} trade{b.count === 1 ? '' : 's'}
                </p>
              </TipBox>
            )
          }}
        />
        <Bar dataKey="count" isAnimationActive={false}>
          {data.map((b) => (
            <Cell key={b.from} fill={b.mid >= 0 ? c.up : c.down} radius={[4, 4, 0, 0] as unknown as number} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
const fullDayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

/** Month calendar: each day tinted by its P&L, with a weekly total column. */
export function PnlCalendar({ daily, onPickDay }: { daily: JournalStats['daily']; onPickDay?: (key: string) => void }) {
  const [today] = useState(() => dayKey(Date.now()))
  // Open on the month of the latest trade (or this month).
  const latest = useMemo(() => {
    const [y, m] = ([...daily.keys()].sort().at(-1) ?? today).split('-').map(Number)
    return { year: y, month: m - 1 }
  }, [daily, today])
  const [cursor, setCursor] = useState<{ year: number; month: number } | null>(null)
  const { year, month } = cursor ?? latest

  const first = new Date(year, month, 1)
  const lead = (first.getDay() + 6) % 7 // Monday first
  const days = new Date(year, month + 1, 0).getDate()
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  while (cells.length % 7) cells.push(null)
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7))

  const keyOf = (d: number) => dayKey(new Date(year, month, d).getTime())
  const monthDays = Array.from({ length: days }, (_, i) => daily.get(keyOf(i + 1))).filter((d) => d !== undefined)
  const maxAbs = Math.max(1, ...monthDays.map((d) => Math.abs(d.pnl)))
  const monthNet = monthDays.reduce((s, d) => s + d.pnl, 0)
  const green = monthDays.filter((d) => d.pnl > 0).length
  const red = monthDays.filter((d) => d.pnl < 0).length

  const step = (delta: number) => {
    const d = new Date(year, month + delta, 1)
    setCursor({ year: d.getFullYear(), month: d.getMonth() })
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <button onClick={() => step(-1)} className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-foreground" aria-label="Previous month">
            <ChevronLeft className="size-4" />
          </button>
          <span className="w-36 text-center text-[13px] font-semibold">{monthFmt.format(first)}</span>
          <button onClick={() => step(1)} className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-foreground" aria-label="Next month">
            <ChevronRight className="size-4" />
          </button>
        </div>
        <span className="text-[12px] text-muted">
          Month <span className={cn('tabular font-mono font-semibold', tone(monthNet))}>{formatMoney(monthNet, true)}</span>
        </span>
        <span className="text-[12px] text-muted">
          <span className="text-up">{green} green</span> · <span className="text-down">{red} red</span> days
        </span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[repeat(7,minmax(0,1fr))_minmax(84px,0.9fr)] gap-1.5 text-[11px]">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Week'].map((d) => (
          <div key={d} className="pb-0.5 text-center text-[10px] font-semibold tracking-wider text-subtle uppercase">
            {d}
          </div>
        ))}
        {weeks.map((week, w) => {
          const weekDays = week.filter((d): d is number => d !== null).map((d) => daily.get(keyOf(d)))
          const weekNet = weekDays.reduce((s, d) => s + (d?.pnl ?? 0), 0)
          const weekTrades = weekDays.reduce((s, d) => s + (d?.trades ?? 0), 0)
          return [
            ...week.map((d, i) => {
              if (d === null) return <div key={`e${w}-${i}`} />
              const k = keyOf(d)
              const info = daily.get(k)
              const strength = info ? 0.12 + 0.55 * Math.min(1, Math.abs(info.pnl) / maxAbs) : 0
              const color = info ? (info.pnl >= 0 ? 'var(--up)' : 'var(--down)') : null
              return (
                <button
                  key={k}
                  disabled={!info}
                  onClick={() => info && onPickDay?.(k)}
                  title={info ? `${fullDayFmt.format(new Date(`${k}T00:00:00`))}: ${formatMoney(info.pnl, true)} · ${info.trades} trades · ${info.wins} won` : undefined}
                  className={cn(
                    'flex min-h-14 flex-col justify-between rounded-lg border p-1.5 text-left transition-colors',
                    info ? 'border-transparent hover:ring-1 hover:ring-border-strong' : 'border-border/60 bg-surface-2/20',
                    k === today && 'ring-1 ring-accent/60',
                  )}
                  style={color ? { background: `color-mix(in oklch, ${color} ${Math.round(strength * 100)}%, transparent)` } : undefined}
                >
                  <span className="text-[10px] text-muted">{d}</span>
                  {info && (
                    <span>
                      <span className="tabular block truncate font-mono text-[11px] font-semibold">{formatCompact(info.pnl)}</span>
                      <span className="block text-[9px] text-muted">{info.trades} tr</span>
                    </span>
                  )}
                </button>
              )
            }),
            <div key={`w${w}`} className="flex min-h-14 flex-col justify-center rounded-lg bg-surface-2/40 px-2 text-right">
              <span className={cn('tabular font-mono text-[11px] font-semibold', weekTrades ? tone(weekNet) : 'text-subtle')}>{weekTrades ? formatCompact(weekNet) : '—'}</span>
              <span className="text-[9px] text-muted">{weekTrades ? `${weekTrades} trades` : ''}</span>
            </div>,
          ]
        })}
      </div>
    </div>
  )
}
