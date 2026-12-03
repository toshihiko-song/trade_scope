/**
 * Persists chart drawings per symbol. Overlays are created with the drawing id as overlay id,
 * so edits (move, lock, remove) map 1:1 onto the backend.
 */
import type { Chart, Overlay, OverlayCreate, OverlayEvent } from 'klinecharts'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { drawingsApi } from '@/features/drawings/api'
import { overlayStyles, readStyle } from '@/features/drawings/style'
import { DRAWING_GROUP, ERASER } from '@/features/drawings/tools'
import { type DrawingStyle, useWorkspace } from '@/features/workspace/store'
import type { Drawing } from '@/shared/lib/types'
import { uid } from '@/shared/lib/utils'

/**
 * Programmatic removals (symbol switch, chart disposal) must not delete drawings on the
 * server; only user removals should. KLineChart fires `onRemoved` synchronously.
 */
let suppressRemovals = 0

export function withSuppressedRemovals(fn: () => void) {
  suppressRemovals++
  try {
    fn()
  } finally {
    suppressRemovals--
  }
}

export interface SelectedDrawing {
  id: string
  kind: string
  style: DrawingStyle
  locked: boolean
}

export interface DrawingMenuState {
  id: string
  kind: string
  x: number
  y: number
}

interface Options {
  chart: Chart | null
  symbol: string
  onContextMenu: (state: DrawingMenuState) => void
  onTextRequest: (id: string, current: string) => void
}

/** `locked` is the drawing's own lock, separate from the global lock and the eraser's temporary one. */
export function toDrawing(o: Overlay, symbol: string, locked: boolean): Drawing {
  return {
    id: o.id,
    symbol,
    kind: o.name,
    points: o.points.map((p) => ({ timestamp: p.timestamp, value: p.value })),
    styles: (o.styles as Record<string, unknown>) ?? null,
    extendData: o.extendData ?? null,
    locked,
    visible: o.visible,
  }
}

export function useDrawings({ chart, symbol, onContextMenu, onTextRequest }: Options) {
  const symbolRef = useRef(symbol)
  useLayoutEffect(() => {
    symbolRef.current = symbol
  })
  const selected = useRef<string | null>(null)
  const [selection, setSelection] = useState<SelectedDrawing | null>(null)
  /** Drawings locked one by one (context menu / style bar). */
  const ownLocks = useRef(new Set<string>())
  const callbacks = useRef({ onContextMenu, onTextRequest })
  useLayoutEffect(() => {
    callbacks.current = { onContextMenu, onTextRequest }
  })
  const magnet = useWorkspace((s) => s.magnet)
  const locked = useWorkspace((s) => s.drawingsLocked)
  const hidden = useWorkspace((s) => s.drawingsHidden)
  const erasing = useWorkspace((s) => s.drawingTool === ERASER)

  const effectiveLock = (id: string) => {
    const st = useWorkspace.getState()
    return st.drawingsLocked || st.drawingTool === ERASER || ownLocks.current.has(id)
  }
  const select = useCallback((o: Overlay | null) => {
    selected.current = o?.id ?? null
    setSelection(o ? { id: o.id, kind: o.name, style: readStyle(o), locked: ownLocks.current.has(o.id) } : null)
  }, [])

  const save = useCallback((o: Overlay) => {
    drawingsApi.save(toDrawing(o, symbolRef.current, ownLocks.current.has(o.id))).catch((e: Error) => toast.error('Could not save drawing', { description: e.message }))
  }, [])

  const handlers = useCallback(
    (): Partial<OverlayCreate> => ({
      onDrawEnd: ({ overlay }: OverlayEvent<unknown>) => {
        useWorkspace.getState().setDrawingTool(null)
        if (overlay.name === 'textNote') {
          callbacks.current.onTextRequest(overlay.id, '')
          return
        }
        save(overlay)
      },
      onPressedMoveEnd: ({ overlay }: OverlayEvent<unknown>) => save(overlay),
      onClick: ({ overlay, chart: c }: OverlayEvent<unknown>) => {
        // Eraser: drawings are locked while it is active (no dragging), so a click just deletes.
        if (useWorkspace.getState().drawingTool === ERASER) c.removeOverlay({ id: overlay.id })
      },
      onRemoved: ({ overlay }: OverlayEvent<unknown>) => {
        if (selected.current === overlay.id) select(null)
        ownLocks.current.delete(overlay.id)
        if (suppressRemovals > 0) return
        drawingsApi.remove(overlay.id).catch(() => undefined)
      },
      onSelected: ({ overlay }: OverlayEvent<unknown>) => {
        if (useWorkspace.getState().drawingTool !== ERASER) select(overlay)
      },
      onDeselected: ({ overlay }: OverlayEvent<unknown>) => {
        if (selected.current === overlay.id) select(null)
      },
      onRightClick: (e: OverlayEvent<unknown>) => {
        const ev = e as OverlayEvent<unknown> & { pageX?: number; pageY?: number }
        callbacks.current.onContextMenu({ id: e.overlay.id, kind: e.overlay.name, x: ev.pageX ?? 0, y: ev.pageY ?? 0 })
      },
      onDoubleClick: ({ overlay }: OverlayEvent<unknown>) => {
        if (overlay.name === 'textNote') {
          callbacks.current.onTextRequest(overlay.id, (overlay.extendData as { text?: string })?.text ?? '')
        }
      },
    }),
    [save, select],
  )

  // Load drawings whenever the chart or symbol changes.
  useEffect(() => {
    if (!chart) return
    let cancelled = false
    withSuppressedRemovals(() => chart.removeOverlay({ groupId: DRAWING_GROUP }))
    ownLocks.current.clear()
    select(null)
    drawingsApi
      .list(symbol)
      .then((drawings) => {
        if (cancelled) return
        const { drawingsHidden } = useWorkspace.getState()
        for (const d of drawings) {
          if (d.locked) ownLocks.current.add(d.id)
          chart.createOverlay({
            ...handlers(),
            id: d.id,
            groupId: DRAWING_GROUP,
            name: d.kind,
            points: d.points,
            styles: d.styles ?? undefined,
            extendData: d.extendData,
            lock: effectiveLock(d.id),
            visible: d.visible && !drawingsHidden,
          } as OverlayCreate)
        }
      })
      .catch((e: Error) => toast.error('Could not load drawings', { description: e.message }))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, symbol, handlers, select])

  // Global lock / hide toggles, and the eraser's temporary lock.
  useEffect(() => {
    if (!chart) return
    for (const o of chart.getOverlays({ groupId: DRAWING_GROUP })) {
      chart.overrideOverlay({ id: o.id, lock: effectiveLock(o.id), visible: !hidden })
    }
    if (erasing) select(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, locked, hidden, erasing, select])

  // Delete key removes the selected drawing.
  useEffect(() => {
    if (!chart) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, [contenteditable], .monaco-editor')) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected.current) {
        chart.removeOverlay({ id: selected.current })
      }
      if (e.key === 'Escape') useWorkspace.getState().setDrawingTool(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [chart])

  const startTool = useCallback(
    (name: string) => {
      if (!chart || name === ERASER) return
      chart.createOverlay({
        ...handlers(),
        id: uid('dr_'),
        groupId: DRAWING_GROUP,
        name,
        mode: magnet ? 'weak_magnet' : 'normal',
        styles: overlayStyles(name, useWorkspace.getState().drawingStyle),
      } as OverlayCreate)
    },
    [chart, handlers, magnet],
  )

  /** Create a finished drawing programmatically (e.g. from the chart context menu). */
  const addDrawing = useCallback(
    (name: string, points: { timestamp?: number; value: number }[]) => {
      if (!chart) return
      const id = uid('dr_')
      const styles = overlayStyles(name, useWorkspace.getState().drawingStyle)
      chart.createOverlay({ ...handlers(), id, groupId: DRAWING_GROUP, name, points, styles } as OverlayCreate)
      const overlay = chart.getOverlays({ id })[0]
      if (overlay) save(overlay)
    },
    [chart, handlers, save],
  )

  /** Drop drawings that were started but not finished (tool switched mid-draw). */
  const cancelUnfinished = useCallback(() => {
    if (!chart) return
    for (const o of chart.getOverlays({ groupId: DRAWING_GROUP })) {
      if (o.currentStep > 0) withSuppressedRemovals(() => chart.removeOverlay({ id: o.id }))
    }
  }, [chart])

  const setText = useCallback(
    (id: string, text: string) => {
      if (!chart) return
      const trimmed = text.trim()
      if (!trimmed) {
        chart.removeOverlay({ id })
        return
      }
      chart.overrideOverlay({ id, extendData: { text: trimmed } })
      const overlay = chart.getOverlays({ id })[0]
      if (overlay) save(overlay)
    },
    [chart, save],
  )

  const clearAll = useCallback(async () => {
    if (!chart) return
    withSuppressedRemovals(() => chart.removeOverlay({ groupId: DRAWING_GROUP }))
    await drawingsApi.clear(symbolRef.current)
  }, [chart])

  const toggleLock = useCallback(
    (id: string) => {
      if (!chart) return
      const o = chart.getOverlays({ id })[0]
      if (!o) return
      if (ownLocks.current.has(id)) ownLocks.current.delete(id)
      else ownLocks.current.add(id)
      chart.overrideOverlay({ id, lock: effectiveLock(id) })
      save(o)
      if (selected.current === id) select(o)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chart, save, select],
  )

  /** Change a drawing's color / thickness / dash. The choice also becomes the default for new drawings. */
  const restyle = useCallback(
    (id: string, style: DrawingStyle) => {
      if (!chart) return
      const o = chart.getOverlays({ id })[0]
      if (!o) return
      chart.overrideOverlay({ id, styles: overlayStyles(o.name, style) })
      const updated = chart.getOverlays({ id })[0] ?? o
      save(updated)
      useWorkspace.getState().setDrawingStyle(style)
      if (selected.current === id) select(updated)
    },
    [chart, save, select],
  )

  const remove = useCallback((id: string) => chart?.removeOverlay({ id }), [chart])

  return { startTool, addDrawing, cancelUnfinished, setText, clearAll, toggleLock, restyle, remove, selection }
}
