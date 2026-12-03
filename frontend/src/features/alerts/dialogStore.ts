import { create } from 'zustand'

import type { AlertInput } from '@/shared/lib/types'

interface AlertDialogState {
  open: boolean
  prefill: Partial<AlertInput>
  /** Extra context for drawing / script alerts (labels shown in the dialog). */
  context?: { drawingLabel?: string }
  show: (prefill: Partial<AlertInput>, context?: AlertDialogState['context']) => void
  close: () => void
}

export const useAlertDialog = create<AlertDialogState>((set) => ({
  open: false,
  prefill: {},
  show: (prefill, context) => set({ open: true, prefill, context }),
  close: () => set({ open: false }),
}))
