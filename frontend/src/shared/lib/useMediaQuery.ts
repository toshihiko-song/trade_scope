import { useEffect, useState } from 'react'

/** Subscribes to a media query. Server-safe and stable across re-renders. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => (typeof window === 'undefined' ? false : window.matchMedia(query).matches))
  useEffect(() => {
    const mq = window.matchMedia(query)
    setMatches(mq.matches)
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return matches
}

/** True below Tailwind's `md` breakpoint: the phone layout (tab bar, full-screen views). */
export function useIsPhone(): boolean {
  return useMediaQuery('(max-width: 767px)')
}
