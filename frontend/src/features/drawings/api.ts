import { api } from '@/shared/lib/api'
import type { Drawing } from '@/shared/lib/types'

export const drawingsApi = {
  list: (symbol: string) => api.get<Drawing[]>('/drawings', { symbol }),
  save: (d: Drawing) => api.put<Drawing>(`/drawings/${encodeURIComponent(d.id)}`, d),
  remove: (id: string) => api.delete(`/drawings/${encodeURIComponent(id)}`),
  clear: (symbol: string) => api.delete<{ deleted: number }>('/drawings', { symbol }),
}
