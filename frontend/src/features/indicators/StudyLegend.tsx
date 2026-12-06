import { AlertCircle, Bell, Code2, Eye, EyeOff, Loader2, Settings2, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import type { Chart, Crosshair } from 'klinecharts'
import { useEffect, useMemo, useState } from 'react'

import { useAlertDialog } from '@/features/alerts/dialogStore'
import { StudySettingsDialog } from '@/features/indicators/StudySettingsDialog'
import type { StudyState } from '@/features/indicators/useStudies'
import { useWorkspace } from '@/features/workspace/store'
import { formatPrice, inferPrecision } from '@/shared/lib/format'
import type { ScriptResult } from '@/shared/lib/types'
import { cn } from '@/shared/lib/utils'
import { Tooltip } from '@/shared/ui/overlays'

/** Timestamp of the bar under the crosshair, or null when the pointer is off the chart. */
function useCrosshairTime(chart: Chart | null): number | null {
  const [time, setTime] = useState<number | null>(null)
  useEffect(() => {
    if (!chart) return
    let frame = 0
    const onChange = (data?: unknown) => {
      const t = (data as Crosshair | undefined)?.kLineData?.timestamp ?? null
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setTime(t))
    }
    chart.subscribeAction('onCrosshairChange', onChange)
    return () => {
      cancelAnimationFrame(frame)
      chart.unsubscribeAction('onCrosshairChange', onChange)
    }
  }, [chart])
  return time
}

function PlotValues({ result, time }: { result: ScriptResult; time: number | null }) {
  const index = useMemo(() => new Map(result.times.map((t, i) => [t, i])), [result])
  const precision = useMemo(() => {
    if (result.meta.precision !== null) return result.meta.precision
    const sample = result.plots.flatMap((p) => p.values.slice(-50)).filter((v): v is number => v !== null)
    return Math.min(inferPrecision(sample), 6)
  }, [result])
  const i = time !== null ? index.get(time) : result.times.length - 1
  if (i === undefined) return null
  const plots = result.plots.filter((p) => p.display !== 'none').slice(0, 6)
  return (
    <span className="tabular flex items-center gap-2 text-[11px]">
      {plots.map((p) => {
        const v = p.values[i - (p.offset || 0)]
        return (
          <span key={p.id} style={{ color: p.colors?.[i] ?? p.color ?? undefined }} title={p.title}>
            {v === null || v === undefined ? '—' : formatPrice(v, precision)}
          </span>
        )
      })}
    </span>
  )
}

export function StudyLegend({ chart, states, symbol, timeframe }: { chart: Chart | null; states: StudyState[]; symbol: string; timeframe: string }) {
  const time = useCrosshairTime(chart)
  const { updateStudy, removeStudy, openEditor } = useWorkspace.getState()
  const showAlert = useAlertDialog((s) => s.show)
  const [editing, setEditing] = useState<string | null>(null)
  const editingState = states.find((s) => s.study.uid === editing)

  if (!states.length) return null
  return (
    <>
      <div className="pointer-events-none absolute top-2 left-2 z-10 flex max-w-[70%] flex-col items-start gap-1 md:top-3 md:left-16">
        <AnimatePresence initial={false}>
          {states.map(({ study, result, loading, error }) => (
            <motion.div
              key={study.uid}
              layout
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: -8, transition: { duration: 0.15 } }}
              transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              className={cn(
                'group pointer-events-auto flex h-7 items-center gap-1.5 rounded-sm border border-border/60 bg-surface/80 pr-1 pl-2.5 text-[12px] backdrop-blur-md transition-colors hover:border-border-strong',
                !study.visible && 'opacity-55',
                error && 'border-down/30',
              )}
            >
              {loading ? (
                <Loader2 className="size-3 animate-spin text-muted" />
              ) : error ? (
                <Tooltip content={error}>
                  <AlertCircle className="size-3.5 text-down" />
                </Tooltip>
              ) : (
                <span className="size-1.5 rounded-full bg-accent" />
              )}
              <span className="font-medium">{result?.meta.shortTitle || result?.meta.title || study.name}</span>
              {result && result.inputs.length > 0 && (
                <span className="tabular text-[11px] text-subtle">
                  {result.inputs
                    .filter((i) => i.type === 'int' || i.type === 'float')
                    .map((i) => String(i.value))
                    .join(' ')}
                </span>
              )}
              {result && study.visible && <PlotValues result={result} time={time} />}
              <div className="ml-1 flex items-center opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                <IconBtn label={study.visible ? 'Hide' : 'Show'} onClick={() => updateStudy(study.uid, { visible: !study.visible })}>
                  {study.visible ? <Eye /> : <EyeOff />}
                </IconBtn>
                <IconBtn label="Settings" onClick={() => setEditing(study.uid)}>
                  <Settings2 />
                </IconBtn>
                {result?.alertconditions.length ? (
                  <IconBtn
                    label="Create alert"
                    onClick={() =>
                      showAlert({
                        kind: 'script',
                        symbol,
                        timeframe,
                        scriptId: study.scriptId,
                        scriptInputs: study.inputs,
                        conditionId: result.alertconditions[0].id,
                        name: `${result.meta.shortTitle || result.meta.title}: ${result.alertconditions[0].title}`,
                        frequency: 'once_per_bar_close',
                      })
                    }
                  >
                    <Bell />
                  </IconBtn>
                ) : null}
                <IconBtn label="Edit source" onClick={() => openEditor(study.scriptId)}>
                  <Code2 />
                </IconBtn>
                <IconBtn label="Remove" onClick={() => removeStudy(study.uid)}>
                  <X />
                </IconBtn>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      {editingState && (
        <StudySettingsDialog
          state={editingState}
          open={Boolean(editing)}
          onOpenChange={(o) => !o && setEditing(null)}
          onApply={(inputs) => updateStudy(editingState.study.uid, { inputs })}
        />
      )}
    </>
  )
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip content={label}>
      <button
        onClick={onClick}
        aria-label={label}
        className="step flex size-6 items-center justify-center rounded-sm text-muted hover:bg-surface-2 hover:text-foreground [&_svg]:size-3.5"
      >
        {children}
      </button>
    </Tooltip>
  )
}
