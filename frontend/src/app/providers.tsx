import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import { Toaster } from 'sonner'

import { useWorkspace } from '@/features/workspace/store'
import { realtime } from '@/shared/lib/realtime'
import { TooltipProvider } from '@/shared/ui/overlays'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 10_000 },
  },
})

function ThemeSync() {
  const theme = useWorkspace((s) => s.theme)
  useEffect(() => {
    const root = document.documentElement
    root.classList.add('theme-transition')
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme
    const t = setTimeout(() => root.classList.remove('theme-transition'), 400)
    return () => clearTimeout(t)
  }, [theme])
  return null
}

export function Providers({ children }: { children: ReactNode }) {
  const theme = useWorkspace((s) => s.theme)
  useEffect(() => realtime.connect(), [])
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={350} skipDelayDuration={150}>
        <ThemeSync />
        {children}
        <Toaster
          theme={theme}
          position="bottom-right"
          closeButton
          toastOptions={{ classNames: { toast: 'panel !bg-elevated !border-border-strong !text-foreground !rounded-xl', description: '!text-muted' } }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  )
}
