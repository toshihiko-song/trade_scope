import { ChevronRight, Eraser, Eye, EyeOff, Lock, Magnet, MousePointer2, Trash2, Unlock } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'

import { ERASER, TOOL_GROUPS, type ToolGroup } from '@/features/drawings/tools'
import { useWorkspace } from '@/features/workspace/store'
import { cn } from '@/shared/lib/utils'
import { Popover, PopoverContent, PopoverTrigger, Tooltip } from '@/shared/ui/overlays'

interface Props {
  onClear: () => void
}

/** Tool selection only updates the workspace store; the chart reacts and starts the tool. */
export function DrawingToolbar({ onClear }: Props) {
  const active = useWorkspace((s) => s.drawingTool)
  const setTool = useWorkspace((s) => s.setDrawingTool)
  const magnet = useWorkspace((s) => s.magnet)
  const locked = useWorkspace((s) => s.drawingsLocked)
  const hidden = useWorkspace((s) => s.drawingsHidden)
  const { toggleMagnet, toggleDrawingsLocked, toggleDrawingsHidden } = useWorkspace.getState()
  // Remember the last tool used per group so the group button repeats it.
  const [lastInGroup, setLastInGroup] = useState<Record<string, string>>({})

  const pick = (group: ToolGroup, name: string) => {
    setLastInGroup((m) => ({ ...m, [group.id]: name }))
    // Re-selecting the active tool restarts it.
    if (useWorkspace.getState().drawingTool === name) setTool(null)
    queueMicrotask(() => setTool(name))
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 32, delay: 0.1 }}
      aria-label="Drawing tools"
      // A rail down the left on a desktop; on a phone the same tools scroll along the foot of
      // the chart, where a thumb reaches them.
      className={cn(
        'float no-scrollbar absolute z-10 flex items-center gap-0.5 rounded-md p-1',
        'inset-x-2 bottom-2 overflow-x-auto',
        'md:inset-x-auto md:top-2 md:bottom-auto md:left-2 md:flex-col md:overflow-visible',
      )}
    >
      <ToolButton label="Cursor" shortcut="Esc" active={!active} onClick={() => setTool(null)}>
        <MousePointer2 />
      </ToolButton>
      <Divider />
      {TOOL_GROUPS.map((group) => {
        const current = group.tools.find((t) => t.name === (lastInGroup[group.id] ?? group.tools[0].name)) ?? group.tools[0]
        const groupActive = group.tools.some((t) => t.name === active)
        const Icon = current.icon
        if (group.tools.length === 1) {
          return (
            <ToolButton key={group.id} label={current.label} active={groupActive} onClick={() => pick(group, current.name)}>
              <Icon />
            </ToolButton>
          )
        }
        return (
          <div key={group.id} className="group/tool relative shrink-0">
            <ToolButton label={current.label} active={groupActive} onClick={() => pick(group, current.name)}>
              <Icon />
            </ToolButton>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  aria-label={`${group.label} tools`}
                  data-dense
                  className="absolute right-0 bottom-0 flex size-3 items-center justify-center rounded-sm text-subtle opacity-70 transition-opacity after:absolute after:-inset-2 after:content-[''] hover:text-foreground hover:opacity-100"
                >
                  <ChevronRight className="size-2.5" />
                </button>
              </PopoverTrigger>
              <PopoverContent side="right" align="start" className="w-52 p-1">
                <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-subtle">{group.label}</p>
                {group.tools.map((t) => (
                  <button
                    key={t.name}
                    onClick={() => pick(group, t.name)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13px] transition-colors hover:bg-surface-2',
                      active === t.name && 'text-accent',
                    )}
                  >
                    <t.icon className="size-4 opacity-80" />
                    {t.label}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
          </div>
        )
      })}
      <ToolButton label="Eraser: click drawings to delete them" shortcut="Esc to stop" active={active === ERASER} onClick={() => setTool(active === ERASER ? null : ERASER)}>
        <Eraser />
      </ToolButton>
      <Divider />
      <ToolButton toggle label={magnet ? 'Magnet on' : 'Magnet off'} active={magnet} onClick={toggleMagnet}>
        <Magnet />
      </ToolButton>
      <ToolButton toggle label={locked ? 'Unlock drawings' : 'Lock drawings'} active={locked} onClick={toggleDrawingsLocked}>
        {locked ? <Lock /> : <Unlock />}
      </ToolButton>
      <ToolButton toggle label={hidden ? 'Show drawings' : 'Hide drawings'} active={hidden} onClick={toggleDrawingsHidden}>
        {hidden ? <EyeOff /> : <Eye />}
      </ToolButton>
      <ToolButton label="Remove all drawings" onClick={onClear} danger>
        <Trash2 />
      </ToolButton>
    </motion.div>
  )
}

function Divider() {
  return <div className="mx-1 h-5 w-px shrink-0 bg-border md:mx-0 md:my-1 md:h-px md:w-5" />
}

function ToolButton({
  label,
  shortcut,
  active,
  toggle,
  danger,
  onClick,
  children,
}: {
  label: string
  shortcut?: string
  active?: boolean
  toggle?: boolean
  danger?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip content={label} side="right" shortcut={shortcut}>
      <button
        onClick={onClick}
        aria-label={label}
        className={cn(
          'step relative flex size-8 shrink-0 items-center justify-center rounded-sm text-muted [&_svg]:size-[17px] [&_svg]:stroke-[1.75]',
          'hover:bg-surface-2 hover:text-foreground',
          danger && 'hover:bg-down/10 hover:text-down',
          active && 'text-foreground',
        )}
      >
        {active && toggle && <span className="absolute inset-0 rounded-sm border border-accent/30 bg-accent/10" />}
        {active && !toggle && (
          <motion.span
            layoutId="tool-active"
            className="absolute inset-0 rounded-sm border border-accent/40 bg-accent/15"
            transition={{ type: 'spring', stiffness: 500, damping: 36 }}
          />
        )}
        <span className="relative">{children}</span>
      </button>
    </Tooltip>
  )
}
