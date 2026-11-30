import { useCallback, useState } from 'react'

const read = <T,>(k: string, d: T): T => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? '') as T
  } catch {
    return d
  }
}

export function useFavorites() {
  const [favs, setFavs] = useState<string[]>(() => read('sofem-fav', []))
  const toggle = useCallback((id: string) => {
    setFavs((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
      localStorage.setItem('sofem-fav', JSON.stringify(next))
      return next
    })
  }, [])
  return { favs, toggle }
}

export const readRecents = (): string[] => read('sofem-recent-nav', [])
export function recordRecent(id: string) {
  const next = [id, ...readRecents().filter((x) => x !== id)].slice(0, 5)
  localStorage.setItem('sofem-recent-nav', JSON.stringify(next))
}

/** Folded group ids. With no saved choice, `defaults` (computed from the current route) applies. */
export function useFolded(defaults: string[] = []) {
  const [folded, setFolded] = useState<string[]>(() => read<string[] | null>('sofem-nav-folded', null) ?? defaults)
  const toggle = useCallback((id: string) => {
    setFolded((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
      localStorage.setItem('sofem-nav-folded', JSON.stringify(next))
      return next
    })
  }, [])
  const unfold = useCallback((id: string) => setFolded((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur)), [])
  /** Accordion: open `id`, fold every other group in `all`. */
  const only = useCallback((id: string, all: string[]) => {
    const next = all.filter((x) => x !== id)
    localStorage.setItem('sofem-nav-folded', JSON.stringify(next))
    setFolded(next)
  }, [])
  return { folded, toggle, unfold, only }
}
