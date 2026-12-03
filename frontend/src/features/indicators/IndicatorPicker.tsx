import { Command } from 'cmdk'
import { Code2, FileCode2, Plus, Sparkles } from 'lucide-react'
import { toast } from 'sonner'

import { useScripts } from '@/features/scripts/api'
import { useWorkspace } from '@/features/workspace/store'
import { Kbd } from '@/shared/ui/input'
import { Dialog, DialogContent } from '@/shared/ui/overlays'

export function IndicatorPicker() {
  const open = useWorkspace((s) => s.indicatorsOpen)
  const { setIndicatorsOpen, addStudy, openEditor } = useWorkspace.getState()
  const { data: scripts = [] } = useScripts()
  const presets = scripts.filter((s) => s.preset)
  const mine = scripts.filter((s) => !s.preset)

  const add = (id: number, name: string) => {
    addStudy(id, name)
    setIndicatorsOpen(false)
    toast.success(`${name} added`)
  }

  return (
    <Dialog open={open} onOpenChange={setIndicatorsOpen}>
      <DialogContent title="Indicators" description="Built-in indicators and your scripts" hideClose className="w-[min(520px,calc(100vw-2rem))] p-0">
        <Command className="flex flex-col" loop>
          <div className="border-b border-border px-4">
            <Command.Input autoFocus placeholder="Search indicators…" className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-subtle" />
          </div>
          <Command.List className="max-h-[420px] overflow-y-auto p-2">
            <Command.Empty className="py-10 text-center text-sm text-muted">No indicators found.</Command.Empty>
            <Command.Group heading="Built-in" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:text-subtle [&_[cmdk-group-heading]]:uppercase">
              {presets.map((s) => (
                <Item key={s.id} onSelect={() => add(s.id, s.name)} icon={<Sparkles className="size-4 text-accent" />} label={s.name} />
              ))}
            </Command.Group>
            <Command.Group heading="My scripts" className="mt-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:text-subtle [&_[cmdk-group-heading]]:uppercase">
              {mine.map((s) => (
                <Item key={s.id} onSelect={() => add(s.id, s.name)} icon={<FileCode2 className="size-4 text-muted" />} label={s.name} />
              ))}
              <Item
                onSelect={() => {
                  setIndicatorsOpen(false)
                  openEditor(null)
                }}
                icon={<Plus className="size-4 text-muted" />}
                label="New script…"
                hint={<Code2 className="size-3.5 text-subtle" />}
              />
            </Command.Group>
          </Command.List>
          <div className="flex items-center gap-3 border-t border-border px-4 py-2.5 text-[11px] text-subtle">
            <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
            <span className="flex items-center gap-1"><Kbd>↵</Kbd> add to chart</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function Item({ icon, label, hint, onSelect }: { icon: React.ReactNode; label: string; hint?: React.ReactNode; onSelect: () => void }) {
  return (
    <Command.Item
      value={label}
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors data-[selected=true]:bg-surface-2"
    >
      {icon}
      <span className="flex-1">{label}</span>
      {hint}
    </Command.Item>
  )
}
