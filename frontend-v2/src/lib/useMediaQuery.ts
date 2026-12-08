import { useSyncExternalStore } from 'react'

/** True while the CSS media query matches. False where matchMedia is missing (tests, old browsers). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
      const m = window.matchMedia(query)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
    () => false,
  )
}

/** Phone-sized screen (below Tailwind's `sm`, 640 px). */
export const usePhone = () => useMediaQuery('(max-width: 639px)')
