/** The small "change timeframe" box that opens when a number is typed on the chart. */
import { Clock } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState, type KeyboardEvent } from 'react'

import { TF_LABEL } from '@/features/chart/period'
import { parseTimeframe, suggestTimeframes } from '@/features/chart/timeframeInput'
import { useTimeframes } from '@/features/market/api'
import { useWorkspace } from '@/features/workspace/store'
import { displaySymbol } from '@/shared/lib/format'
import { cn } from '@/shared/lib/utils'
import { Kbd } from '@/shared/ui/input'

export function TimeframeQuickSwitch() {
  const text = useWorkspace((s) => s.quickTf)
  return <AnimatePresence>{text !== null && <QuickBox key="tf" text={text} />}</AnimatePresence>
}

function QuickBox({ text }: { text: string }) {
  const symbol = useWorkspace((s) => s.symbol)
  const current = useWorkspace((s) => s.timeframe)
  const { setQuickTf, setTimeframe } = useWorkspace.getState()
  const { data: supported } = useTimeframes(symbol)
  const [active, setActive] = useState(0)

  const exact = parseTimeframe(text)
  const options = suggestTimeframes(text).filter((tf) => !supported || supported.includes(tf))
  const unavailable = exact && supported && !supported.includes(exact)
  const pick = options[Math.min(active, options.length - 1)]

  const close = () => setQuickTf(null)
  const apply = () => {
    if (!pick) return
    setTimeframe(pick)
    close()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      apply()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const n = options.length
      if (n) setActive((a) => (Math.min(a, n - 1) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: -8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.98, transition: { duration: 0.12 } }}
      transition={{ type: 'spring', stiffness: 520, damping: 34 }}
      className="float absolute top-3 left-1/2 z-30 w-64 -translate-x-1/2 overflow-hidden rounded-md"
      data-testid="tf-quick-switch"
    >
      <div className="flex items-center gap-2 border-b border-border px-3">
        <Clock className="size-4 text-subtle" />
        <input
          autoFocus
          value={text}
          onChange={(e) => {
            setActive(0)
            setQuickTf(e.target.value.slice(0, 6))
          }}
          onKeyDown={onKeyDown}
          onBlur={close}
          spellCheck={false}
          aria-label="Change timeframe"
          placeholder="15, 4h, 1d…"
          className="tabular h-11 min-w-0 flex-1 bg-transparent font-mono text-[15px] outline-none placeholder:text-subtle"
        />
        <Kbd>↵</Kbd>
      </div>
      <div className="p-1.5">
        {options.length > 0 ? (
          options.map((tf) => (
            <button
              key={tf}
              type="button"
              // Keep focus in the input so blur doesn't close the box before the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setTimeframe(tf)
                close()
              }}
              onMouseEnter={() => setActive(options.indexOf(tf))}
              className={cn(
                'flex w-full items-center justify-between rounded-sm px-2.5 py-2 text-left text-[13.5px] transition-colors duration-150',
                tf === pick ? 'bg-accent/15 text-foreground' : 'text-muted hover:bg-surface-2 hover:text-foreground',
              )}
            >
              <span className="font-mono font-medium">{TF_LABEL[tf]}</span>
              {tf === current && <span className="text-[11px] text-subtle">current</span>}
            </button>
          ))
        ) : (
          <p className="px-2.5 py-2 text-[13px] leading-snug text-subtle">
            {unavailable
              ? `${TF_LABEL[exact]} isn't available for ${displaySymbol(symbol)}`
              : 'No matching timeframe. Try 1, 5, 15, 1h, 4h, 1d or 1w.'}
          </p>
        )}
      </div>
    </motion.div>
  )
}
