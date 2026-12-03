/**
 * Type straight onto the chart: a letter opens symbol search with what you typed, a digit opens
 * the timeframe box. Keys are left alone while typing in a field, the editor, or any open dialog/menu,
 * and when a modifier is held (so Ctrl/⌘/Alt shortcuts keep working).
 */
import { useEffect } from 'react'

import { useWorkspace } from '@/features/workspace/store'

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable || el.closest('input, textarea, select, .monaco-editor')) return true
  return false
}

export function useTypeToSearch() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key.length !== 1 || !/[a-z0-9]/i.test(e.key)) return
      if (isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return
      const { searchOpen, quickTf, openSearch, setQuickTf } = useWorkspace.getState()
      if (searchOpen || quickTf !== null) return
      e.preventDefault()
      if (/\d/.test(e.key)) setQuickTf(e.key)
      else openSearch(e.key)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
