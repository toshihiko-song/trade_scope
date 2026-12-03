/** Floating bar for the selected drawing: color, thickness, line style, lock and delete. */
import { Lock, Trash2, Unlock } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'

import { PALETTE } from '@/features/chart/theme'
import { DRAWING_COLORS, LINE_WIDTHS } from '@/features/drawings/style'
import { ALL_TOOLS } from '@/features/drawings/tools'
import type { SelectedDrawing } from '@/features/drawings/useDrawings'
import { type DrawingStyle, type LineDash, useWorkspace } from '@/features/workspace/store'
import { cn } from '@/shared/lib/utils'
import { Popover, PopoverContent, PopoverTrigger, Tooltip } from '@/shared/ui/overlays'

interface Props {
  selection: SelectedDrawing | null
  onStyle: (id: string, style: DrawingStyle) => void
  onToggleLock: (id: string) => void
  onDelete: (id: string) => void
}

const NO_STROKE = new Set(['textNote'])
const DASHES: { dash: LineDash; label: string; array?: string }[] = [
  { dash: 'solid', label: 'Solid' },
  { dash: 'dashed', label: 'Dashed', array: '5 3' },
  { dash: 'dotted', label: 'Dotted', array: '1.5 2.5' },
]

export function DrawingStyleBar({ selection, onStyle, onToggleLock, onDelete }: Props) {
  return (
    <AnimatePresence>
      {selection && <Bar key="style-bar" selection={selection} onStyle={onStyle} onToggleLock={onToggleLock} onDelete={onDelete} />}
    </AnimatePresence>
  )
}

function Bar({ selection, onStyle, onToggleLock, onDelete }: Props & { selection: SelectedDrawing }) {
  const theme = useWorkspace((s) => s.theme)
  const { id, kind, style, locked } = selection
  const color = style.color ?? PALETTE[theme].accent
  const apply = (patch: Partial<DrawingStyle>) => onStyle(id, { ...style, color, ...patch })
  const label = ALL_TOOLS.find((t) => t.name === kind)?.label ?? 'Drawing'

  return (
    <motion.div
      initial={{ opacity: 0, y: -8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.98, transition: { duration: 0.12 } }}
      transition={{ type: 'spring', stiffness: 520, damping: 34 }}
      // Clicks here must not reach the chart (which would deselect the drawing).
      onPointerDown={(e) => e.stopPropagation()}
      className="panel absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-xl bg-elevated/95 p-1 shadow-xl backdrop-blur"
      data-testid="drawing-style-bar"
    >
      <span className="px-2 text-[11px] font-medium text-subtle">{label}</span>
      <Sep />

      <Popover>
        <Tooltip content="Color">
          <PopoverTrigger asChild>
            <button aria-label="Drawing color" className="flex size-8 items-center justify-center rounded-lg transition-colors hover:bg-surface-2">
              <span className="size-4 rounded-full ring-2 ring-white/15 ring-offset-1 ring-offset-transparent" style={{ background: color }} />
            </button>
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent side="bottom" align="center" className="w-[212px] p-2.5" onPointerDown={(e) => e.stopPropagation()}>
          <div className="grid grid-cols-6 gap-1.5">
            {DRAWING_COLORS.map((c) => (
              <button
                key={c}
                aria-label={`Color ${c}`}
                onClick={() => apply({ color: c })}
                className={cn(
                  'size-7 rounded-md ring-1 ring-white/10 transition-transform hover:scale-110',
                  c.toLowerCase() === color.toLowerCase() && 'ring-2 ring-foreground',
                )}
                style={{ background: c }}
              />
            ))}
          </div>
          <label className="mt-2.5 flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-xs text-muted hover:text-foreground">
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#8b7cff'}
              onChange={(e) => apply({ color: e.target.value })}
              className="size-6 cursor-pointer rounded border-0 bg-transparent p-0"
            />
            Custom color…
          </label>
        </PopoverContent>
      </Popover>

      {!NO_STROKE.has(kind) && (
        <>
          <Sep />
          {LINE_WIDTHS.map((w) => (
            <Tooltip key={w} content={`Thickness ${w}px`}>
              <button
                aria-label={`Thickness ${w}`}
                onClick={() => apply({ width: w })}
                className={cn(
                  'flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-foreground',
                  style.width === w && 'bg-accent/15 text-foreground',
                )}
              >
                <span className="w-4 rounded-full bg-current" style={{ height: Math.max(1, w) }} />
              </button>
            </Tooltip>
          ))}
          <Sep />
          {DASHES.map((d) => (
            <Tooltip key={d.dash} content={d.label}>
              <button
                aria-label={`${d.label} line`}
                onClick={() => apply({ dash: d.dash })}
                className={cn(
                  'flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-foreground',
                  style.dash === d.dash && 'bg-accent/15 text-foreground',
                )}
              >
                <svg width="18" height="4" viewBox="0 0 18 4">
                  <line x1="1" y1="2" x2="17" y2="2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeDasharray={d.array} />
                </svg>
              </button>
            </Tooltip>
          ))}
        </>
      )}

      <Sep />
      <Tooltip content={locked ? 'Unlock' : 'Lock'}>
        <button
          aria-label={locked ? 'Unlock drawing' : 'Lock drawing'}
          onClick={() => onToggleLock(id)}
          className={cn(
            'flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-foreground [&_svg]:size-4',
            locked && 'text-accent',
          )}
        >
          {locked ? <Lock /> : <Unlock />}
        </button>
      </Tooltip>
      <Tooltip content="Delete" shortcut="Del">
        <button
          aria-label="Delete drawing"
          onClick={() => onDelete(id)}
          className="flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-down/10 hover:text-down [&_svg]:size-4"
        >
          <Trash2 />
        </button>
      </Tooltip>
    </motion.div>
  )
}

function Sep() {
  return <div className="mx-0.5 h-5 w-px bg-border" />
}
