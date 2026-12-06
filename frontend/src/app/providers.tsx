import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import { Toaster } from 'sonner'

import { useWorkspace } from '@/features/workspace/store'
import { realtime } from '@/shared/lib/realtime'
import { useIsPhone } from '@/shared/lib/useMediaQuery'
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
    // Keep the browser chrome on the same grade as the page.
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => m.remove())
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.content = theme === 'dark' ? '#0a0d14' : '#f5f7fa'
    document.head.append(meta)
    const t = setTimeout(() => root.classList.remove('theme-transition'), 400)
    return () => clearTimeout(t)
  }, [theme])
  return null
}

export function Providers({ children }: { children: ReactNode }) {
  const theme = useWorkspace((s) => s.theme)
  const phone = useIsPhone()
  useEffect(() => realtime.connect(), [])
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={350} skipDelayDuration={150}>
        <ThemeSync />
        {children}
        <Toaster
          theme={theme}
          // On a phone a toast at the foot would sit under the tab bar, so it comes from the top.
          position={phone ? 'top-center' : 'bottom-right'}
          offset={phone ? 12 : 16}
          closeButton
          toastOptions={{
            classNames: {
              toast: 'float !rounded-md !text-foreground',
              title: '!text-[13.5px] !font-medium',
              description: '!text-muted !text-[12.5px]',
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  )
}
