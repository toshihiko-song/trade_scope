import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { toast } from 'sonner'

import { ALERTS_KEY, EVENTS_KEY } from '@/features/alerts/api'
import { useWorkspace } from '@/features/workspace/store'
import { realtime } from '@/shared/lib/realtime'

/** A soft two-note chime synthesised with WebAudio (no asset needed). */
function chime() {
  try {
    const ctx = new AudioContext()
    const now = ctx.currentTime
    ;[880, 1318.5].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, now + i * 0.12)
      gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.12 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.5)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now + i * 0.12)
      osc.stop(now + i * 0.12 + 0.55)
    })
    setTimeout(() => void ctx.close(), 1200)
  } catch {
    /* audio unavailable */
  }
}

export function useAlertNotifications() {
  const qc = useQueryClient()
  useEffect(
    () =>
      realtime.onEvent((event) => {
        if (event.type === 'alert') {
          chime()
          const symbol = event.symbol as string | undefined
          toast(event.title as string, {
            description: event.message as string,
            duration: 12_000,
            action: symbol ? { label: 'Open chart', onClick: () => useWorkspace.getState().setSymbol(symbol) } : undefined,
          })
          void qc.invalidateQueries({ queryKey: EVENTS_KEY })
        }
        if (event.type === 'alerts_changed') {
          void qc.invalidateQueries({ queryKey: ALERTS_KEY })
          void qc.invalidateQueries({ queryKey: EVENTS_KEY })
        }
        if (event.type === 'error') {
          toast.error(String(event.message))
        }
      }),
    [qc],
  )
}
