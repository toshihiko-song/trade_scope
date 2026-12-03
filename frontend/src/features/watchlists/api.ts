import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { api } from '@/shared/lib/api'
import type { Watchlist } from '@/shared/lib/types'

const KEY = ['watchlists']

export function useWatchlists() {
  return useQuery({ queryKey: KEY, queryFn: () => api.get<Watchlist[]>('/watchlists') })
}

function useReplaceList() {
  const qc = useQueryClient()
  return (updated: Watchlist) =>
    qc.setQueryData<Watchlist[]>(KEY, (lists) => lists?.map((l) => (l.id === updated.id ? updated : l)))
}

export function useCreateWatchlist() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { name: string; symbols?: string[] }) => api.post<Watchlist>('/watchlists', body),
    onSuccess: (wl) => qc.setQueryData<Watchlist[]>(KEY, (lists) => [...(lists ?? []), wl]),
  })
}

export function useRenameWatchlist() {
  const replace = useReplaceList()
  return useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => api.patch<Watchlist>(`/watchlists/${id}`, { name }),
    onSuccess: replace,
  })
}

export function useDeleteWatchlist() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.delete(`/watchlists/${id}`),
    onSuccess: (_r, id) => qc.setQueryData<Watchlist[]>(KEY, (lists) => lists?.filter((l) => l.id !== id)),
  })
}

export function useAddToWatchlist() {
  const replace = useReplaceList()
  return useMutation({
    mutationFn: ({ id, symbol }: { id: number; symbol: string }) =>
      api.post<Watchlist>(`/watchlists/${id}/items`, { symbol }),
    onSuccess: (wl, { symbol }) => {
      replace(wl)
      toast.success(`Added to ${wl.name}`, { description: symbol })
    },
  })
}

export function useRemoveFromWatchlist() {
  const replace = useReplaceList()
  return useMutation({
    mutationFn: ({ id, itemId }: { id: number; itemId: number }) => api.delete<Watchlist>(`/watchlists/${id}/items/${itemId}`),
    onSuccess: replace,
  })
}

export function useReorderItems() {
  const qc = useQueryClient()
  const replace = useReplaceList()
  return useMutation({
    mutationFn: ({ id, ids }: { id: number; ids: number[] }) => api.put<Watchlist>(`/watchlists/${id}/items/order`, { ids }),
    onMutate: ({ id, ids }) => {
      // Optimistic: reorder immediately so drag-and-drop feels instant.
      qc.setQueryData<Watchlist[]>(KEY, (lists) =>
        lists?.map((l) => {
          if (l.id !== id) return l
          const byId = new Map(l.items.map((i) => [i.id, i]))
          return { ...l, items: ids.map((iid, position) => ({ ...byId.get(iid)!, position })) }
        }),
      )
    },
    onSuccess: replace,
  })
}
