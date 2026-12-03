import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/shared/lib/api'
import type { Preferences, SystemInfo } from '@/shared/lib/types'

export function usePreferences() {
  return useQuery({ queryKey: ['preferences'], queryFn: () => api.get<Preferences>('/settings/preferences') })
}

export function useSystemInfo() {
  return useQuery({ queryKey: ['system'], queryFn: () => api.get<SystemInfo>('/settings/system'), staleTime: Infinity })
}

export function useUpdatePreferences() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Preferences>) => api.patch<Preferences>('/settings/preferences', patch),
    onSuccess: (prefs) => qc.setQueryData(['preferences'], prefs),
  })
}
