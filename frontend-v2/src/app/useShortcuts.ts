import { useEffect } from 'react'

/** True while the user is typing somewhere (or a dialog is open), so single-key shortcuts stay out of the way. */
export const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  if (!el?.tagName) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || !!el.closest?.('[role="combobox"],[role="dialog"]')
}

/** List pages that have a creation route (mirrors the `/new` routes declared in App.tsx). */
export const NEW_ROUTES: ReadonlySet<string> = new Set(['/sales/quotes/new', '/sales/orders/new', '/sales/delivery/new', '/sales/invoices/new', '/production/work-orders/new', '/purchasing/orders/new', '/purchasing/invoices/new', '/purchasing/rfq/new'])

/** List page → its "new" page, found by convention: `<path>/new` is a route the app really has. */
export const newPathFor = (pathname: string, known: ReadonlySet<string>) => {
  const clean = pathname.replace(/\/+$/, '')
  return known.has(`${clean}/new`) ? `${clean}/new` : null
}

/** Single-key shortcuts: `/` focus search (opens the palette), `N` new on list pages, `?` help. */
export function useShortcuts({ onSearch, onNew, onHelp }: { onSearch: () => void; onNew: () => void; onHelp: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
      if (e.key === '/') { e.preventDefault(); onSearch() }
      else if (e.key === '?') { e.preventDefault(); onHelp() }
      else if (e.key.toLowerCase() === 'n') { e.preventDefault(); onNew() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onSearch, onNew, onHelp])
}
