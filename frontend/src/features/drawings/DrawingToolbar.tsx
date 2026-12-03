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
      className="panel absolute top-3 left-3 z-10 flex flex-col items-center gap-0.5 rounded-xl p-1"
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
          <div key={group.id} className="group/tool relative">
            <ToolButton label={current.label} active={groupActive} onClick={() => pick(group, current.name)}>
              <Icon />
            </ToolButton>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  aria-label={`${group.label} tools`}
                  className="absolute right-0 bottom-0 flex size-3 items-center justify-center rounded-sm text-subtle opacity-60 transition hover:text-foreground hover:opacity-100"
                >
                  <ChevronRight className="size-2.5" />
                </button>
              </PopoverTrigger>
              <PopoverContent side="right" align="start" className="w-52 p-1">
                <p className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold tracking-widest text-subtle uppercase">{group.label}</p>
                {group.tools.map((t) => (
                  <button
                    key={t.name}
                    onClick={() => pick(group, t.name)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors hover:bg-surface-2',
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
  return <div className="my-1 h-px w-5 bg-border" />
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
          'relative flex size-8 items-center justify-center rounded-lg text-muted transition-colors duration-150 [&_svg]:size-[17px] [&_svg]:stroke-[1.75]',
          'hover:bg-surface-2 hover:text-foreground',
          danger && 'hover:bg-down/10 hover:text-down',
          active && 'text-foreground',
        )}
      >
        {active && toggle && <span className="absolute inset-0 rounded-lg bg-accent/10 ring-1 ring-accent/20" />}
        {active && !toggle && (
          <motion.span
            layoutId="tool-active"
            className="absolute inset-0 rounded-lg bg-accent/15 ring-1 ring-accent/30"
            transition={{ type: 'spring', stiffness: 500, damping: 36 }}
          />
        )}
        <span className="relative">{children}</span>
      </button>
    </Tooltip>
  )
}
