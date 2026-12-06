import Editor, { type OnMount } from '@monaco-editor/react'
import { Check, CircleAlert, Copy, FilePlus2, FlaskConical, Loader2, Play, Plus, Save, Trash2, TriangleAlert } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState, useLayoutEffect } from 'react'
import { toast } from 'sonner'

import { isStrategySource, useTester } from '@/features/backtest/store'
import { MONO_FONT } from '@/features/chart/theme'
import { monaco, PINE, setupPineLanguage } from '@/features/scripts/monaco'
import { runScript, ScriptRunError, useDeleteScript, useSaveScript, useScripts } from '@/features/scripts/api'
import { useWorkspace } from '@/features/workspace/store'
import type { Script, ScriptResult } from '@/shared/lib/types'
import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/button'
import { Badge, Kbd } from '@/shared/ui/input'
import { Tooltip } from '@/shared/ui/overlays'

const TEMPLATE = `//@version=5
indicator("My indicator", overlay=true)

fastLen = input.int(9, "Fast length", minval=1)
slowLen = input.int(21, "Slow length", minval=1)

fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)

plot(fast, "Fast", color=#5ab9fc, linewidth=2)
plot(slow, "Slow", color=#3ddc9a, linewidth=2)
plotshape(ta.crossover(fast, slow), "Bull cross", shape.triangleup, location.belowbar, color=#3ddc9a)
plotshape(ta.crossunder(fast, slow), "Bear cross", shape.triangledown, location.abovebar, color=#ff6d72)

alertcondition(ta.crossover(fast, slow), "Bullish cross", "{{ticker}} fast EMA crossed above slow EMA")
alertcondition(ta.crossunder(fast, slow), "Bearish cross", "{{ticker}} fast EMA crossed below slow EMA")
`

type Status =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'ok'; result: ScriptResult; ms: number }
  | { kind: 'error'; message: string; line?: number; col?: number }

function titleOf(source: string): string | null {
  return /indicator\(\s*["']([^"']+)["']/.exec(source)?.[1] ?? null
}

export default function ScriptEditor() {
  const { data: scripts = [] } = useScripts()
  const editorScriptId = useWorkspace((s) => s.editorScriptId)
  const theme = useWorkspace((s) => s.theme)
  const symbol = useWorkspace((s) => s.symbol)
  const timeframe = useWorkspace((s) => s.timeframe)
  const studies = useWorkspace((s) => s.studies)
  const { openEditor, addStudy } = useWorkspace.getState()
  const save = useSaveScript()
  const del = useDeleteScript()

  const current = scripts.find((s) => s.id === editorScriptId) ?? null
  const [source, setSource] = useState(current?.source ?? TEMPLATE)
  const [name, setName] = useState(current?.name ?? 'My indicator')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null)
  const dirty = current ? source !== current.source || name !== current.name : true

  // Load the selected script into the editor.
  const loadedId = useRef<number | null | undefined>(undefined)
  useEffect(() => {
    if (loadedId.current === editorScriptId && (current || editorScriptId === null)) return
    if (editorScriptId !== null && !current) return // wait for the list
    loadedId.current = editorScriptId
    setSource(current?.source ?? TEMPLATE)
    setName(current?.name ?? 'My indicator')
    setStatus({ kind: 'idle' })
  }, [editorScriptId, current])

  const setMarkers = useCallback((err?: { message: string; line?: number; col?: number }) => {
    const model = editorRef.current?.getModel()
    if (!model) return
    monaco.editor.setModelMarkers(
      model,
      'pinelite',
      err?.line
        ? [
            {
              severity: monaco.MarkerSeverity.Error,
              message: err.message,
              startLineNumber: err.line,
              endLineNumber: err.line,
              startColumn: err.col ?? 1,
              endColumn: model.getLineMaxColumn(err.line),
            },
          ]
        : [],
    )
  }, [])

  const check = useCallback(async () => {
    setStatus({ kind: 'running' })
    const t0 = performance.now()
    try {
      const result = await runScript({ source, symbol, timeframe, limit: 500 })
      setMarkers()
      setStatus({ kind: 'ok', result, ms: Math.round(performance.now() - t0) })
      return true
    } catch (e) {
      const err = e instanceof ScriptRunError ? e.error : { message: (e as Error).message }
      setMarkers(err)
      setStatus({ kind: 'error', ...err })
      return false
    }
  }, [source, symbol, timeframe, setMarkers])

  const doSave = useCallback(
    async (opts: { asNew?: boolean } = {}): Promise<Script | null> => {
      const finalName = name.trim() || titleOf(source) || 'Untitled'
      const id = opts.asNew || current?.preset ? null : current?.id
      try {
        const saved = await save.mutateAsync({ id, name: opts.asNew || current?.preset ? `${finalName}${current ? ' (copy)' : ''}` : finalName, source })
        loadedId.current = saved.id
        openEditor(saved.id)
        setName(saved.name)
        toast.success(id ? 'Script saved' : 'Script created', { description: saved.name })
        return saved
      } catch (e) {
        toast.error('Save failed', { description: (e as Error).message })
        return null
      }
    },
    [name, source, current, save, openEditor],
  )

  const addToChart = useCallback(async () => {
    if (!(await check())) return
    const saved = dirty ? await doSave() : current
    if (!saved) return
    if (!useWorkspace.getState().studies.some((st) => st.scriptId === saved.id)) addStudy(saved.id, saved.name)
    toast.success('Added to chart', { description: saved.name })
  }, [check, dirty, doSave, current, addStudy])

  /** Strategies: save if needed, then open the strategy tester on this script. */
  const backtest = useCallback(async () => {
    if (!(await check())) return
    const saved = dirty ? await doSave() : current
    if (!saved) return
    useTester.getState().setScript(saved.id)
    useWorkspace.getState().setDock(true, 'tester')
  }, [check, dirty, doSave, current])

  // Keyboard shortcuts inside Monaco (refs keep the latest callbacks).
  const actions = useRef({ doSave, addToChart, check })
  useLayoutEffect(() => {
    actions.current = { doSave, addToChart, check }
  })
  const onMount: OnMount = (editor) => {
    editorRef.current = editor
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void actions.current.doSave())
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => void actions.current.addToChart())
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => void actions.current.check())
  }

  const onChart = current ? studies.some((s) => s.scriptId === current.id) : false
  const presets = scripts.filter((s) => s.preset)
  const mine = scripts.filter((s) => !s.preset)

  return (
    <div className="flex h-full min-h-0">
      {/* Library */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-border lg:flex">
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-[11px] font-medium text-subtle">Library</span>
          <Tooltip content="New script">
            <button onClick={() => openEditor(null)} className="step rounded-sm p-1.5 text-muted hover:bg-surface-2 hover:text-foreground">
              <FilePlus2 className="size-3.5" />
            </button>
          </Tooltip>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          <LibraryGroup label="My scripts" items={mine} activeId={editorScriptId} empty="Nothing saved yet" />
          <LibraryGroup label="Built-in" items={presets} activeId={editorScriptId} />
        </div>
      </aside>

      {/* Editor */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto border-b border-border px-2 py-1.5 sm:px-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={current?.preset}
            className="h-8 min-w-24 flex-1 rounded-sm bg-transparent px-2 text-[13px] font-medium outline-none hover:bg-surface-2/60 focus:bg-surface-2/60 disabled:opacity-70"
          />
          {current?.preset && <Badge tone="accent">built-in · read-only</Badge>}
          {dirty && !current?.preset && <span className="size-1.5 rounded-full bg-accent" title="Unsaved changes" />}
          <div className="flex shrink-0 items-center gap-1">
            <Tooltip content="Compile and run on the current chart" shortcut="⇧⌘↵">
              <Button size="sm" variant="ghost" onClick={() => void check()} disabled={status.kind === 'running'}>
                {status.kind === 'running' ? <Loader2 className="animate-spin" /> : <Play />} Run
              </Button>
            </Tooltip>
            {current?.preset ? (
              <Button size="sm" variant="secondary" onClick={() => void doSave({ asNew: true })}>
                <Copy /> Make a copy
              </Button>
            ) : (
              <Tooltip content="Save" shortcut="⌘S">
                <Button size="sm" variant="secondary" onClick={() => void doSave()} disabled={save.isPending || !dirty}>
                  <Save /> Save
                </Button>
              </Tooltip>
            )}
            {isStrategySource(source) && (
              <Tooltip content="Run this strategy in the strategy tester">
                <Button size="sm" variant="secondary" onClick={() => void backtest()}>
                  <FlaskConical /> Backtest
                </Button>
              </Tooltip>
            )}
            <Tooltip content={onChart ? 'Already on the chart — saving updates it' : 'Add to chart'} shortcut="⌘↵">
              <Button size="sm" variant="primary" onClick={() => void addToChart()} disabled={onChart && !dirty}>
                {onChart ? <Check /> : <Plus />} {onChart ? 'On chart' : 'Add to chart'}
              </Button>
            </Tooltip>
            {current && !current.preset && (
              <Tooltip content="Delete script">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => {
                    if (!confirm(`Delete “${current.name}”?`)) return
                    del.mutate(current.id, { onSuccess: () => openEditor(null) })
                  }}
                >
                  <Trash2 />
                </Button>
              </Tooltip>
            )}
          </div>
        </div>

        <div className="relative min-h-0 flex-1">
          <Editor
            language={PINE}
            theme={theme === 'dark' ? 'tradescope-dark' : 'tradescope-light'}
            value={source}
            onChange={(v) => setSource(v ?? '')}
            beforeMount={setupPineLanguage}
            onMount={onMount}
            loading={<Loader2 className="size-5 animate-spin text-muted" />}
            options={{
              readOnly: current?.preset,
              fontFamily: MONO_FONT,
              fontSize: 13,
              lineHeight: 21,
              fontLigatures: true,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              renderLineHighlight: 'all',
              smoothScrolling: true,
              cursorBlinking: 'smooth',
              cursorSmoothCaretAnimation: 'on',
              padding: { top: 12, bottom: 12 },
              tabSize: 4,
              automaticLayout: true,
              overviewRulerLanes: 0,
              guides: { indentation: true },
              scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
            }}
          />
        </div>

        <StatusBar status={status} />
      </div>
    </div>
  )
}

function LibraryGroup({ label, items, activeId, empty }: { label: string; items: Script[]; activeId: number | null; empty?: string }) {
  const openEditor = useWorkspace((s) => s.openEditor)
  return (
    <div className="mb-2">
      <div className="px-2 pt-2 pb-1 text-[11px] font-medium text-subtle">{label}</div>
      {items.length === 0 && empty && <div className="px-2 py-1 text-[11px] text-subtle italic">{empty}</div>}
      {items.map((s) => (
        <button
          key={s.id}
          onClick={() => openEditor(s.id)}
          data-dense
          className={cn(
            'relative flex w-full items-center rounded-sm px-2 py-1.5 text-left text-[12px] transition-colors duration-150',
            s.id === activeId ? 'text-foreground' : 'text-muted hover:bg-surface-2/60 hover:text-foreground',
          )}
        >
          {s.id === activeId && (
            <motion.span layoutId="script-active" className="absolute inset-0 rounded-sm bg-surface-2" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />
          )}
          <span className="relative truncate">{s.name}</span>
        </button>
      ))}
    </div>
  )
}

function StatusBar({ status }: { status: Status }) {
  return (
    <div className="flex h-8 items-center gap-3 border-t border-border px-2 text-[11px] sm:px-3">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={status.kind}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.15 }}
          className="flex min-w-0 flex-1 items-center gap-2"
        >
          {status.kind === 'idle' && <span className="text-subtle">Ready — run to compile against the current chart</span>}
          {status.kind === 'running' && (
            <span className="flex items-center gap-1.5 text-muted">
              <Loader2 className="size-3 animate-spin" /> Compiling…
            </span>
          )}
          {status.kind === 'ok' && (
            <>
              <span className="flex items-center gap-1.5 text-up">
                <Check className="size-3" /> Compiled in {status.ms} ms
              </span>
              <span className="text-subtle">
                {status.result.plots.length} plots · {status.result.inputs.length} inputs · {status.result.alertconditions.length} alert conditions ·{' '}
                {status.result.meta.overlay ? 'overlay' : 'separate pane'}
              </span>
              {status.result.warnings.length > 0 && (
                <Tooltip content={status.result.warnings.join('\n')}>
                  <span className="flex items-center gap-1 text-warn">
                    <TriangleAlert className="size-3" /> {status.result.warnings.length} warnings
                  </span>
                </Tooltip>
              )}
            </>
          )}
          {status.kind === 'error' && (
            <span className="flex min-w-0 items-center gap-1.5 text-down">
              <CircleAlert className="size-3 shrink-0" />
              {status.line ? <span className="tabular shrink-0 font-medium">Line {status.line}:{status.col}</span> : null}
              <span className="truncate">{status.message}</span>
            </span>
          )}
        </motion.div>
      </AnimatePresence>
      <span className="ml-auto hidden items-center gap-1 text-subtle lg:flex">
        <Kbd>⌘S</Kbd> save <Kbd>⌘↵</Kbd> add to chart
      </span>
    </div>
  )
}
