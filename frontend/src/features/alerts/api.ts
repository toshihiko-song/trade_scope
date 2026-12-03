import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/shared/lib/api'
import type { Alert, AlertEvent, AlertInput, Channel } from '@/shared/lib/types'

export const ALERTS_KEY = ['alerts']
export const EVENTS_KEY = ['alert-events']

export function useAlerts() {
  return useQuery({ queryKey: ALERTS_KEY, queryFn: () => api.get<Alert[]>('/alerts') })
}

export function useAlertEvents() {
  return useQuery({ queryKey: EVENTS_KEY, queryFn: () => api.get<AlertEvent[]>('/alerts/events', { limit: 200 }) })
}

export function useCreateAlert() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: AlertInput) => api.post<Alert>('/alerts', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ALERTS_KEY }),
  })
}

export function useUpdateAlert() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: number } & Partial<Alert>) => api.patch<Alert>(`/alerts/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ALERTS_KEY }),
  })
}

export function useDeleteAlert() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.delete(`/alerts/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ALERTS_KEY }),
  })
}

export function useClearEvents() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.delete('/alerts/events'),
    onSuccess: () => qc.invalidateQueries({ queryKey: EVENTS_KEY }),
  })
}

export function testNotifier(channel: Channel) {
  return api.post<{ channel: string; result: string }>('/alerts/notifiers/test', { channel })
}
