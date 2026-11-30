import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { CommandPalette } from './CommandPalette'
import { WorkspaceTabs } from './WorkspaceTabs'
import { itemForPath } from './nav'
import { recordRecent } from './useNavState'
import { useT } from '../i18n'

export function Shell({ role, userName, onLogout }: { role: string; userName?: string; onLogout?: () => void }) {
  const { t } = useT()
  const [palette, setPalette] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setMobileNav(false) }, [pathname])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const hit = itemForPath(pathname)
    if (hit) recordRecent(hit.id)
  }, [pathname])

  return (
    <div className="flex h-full bg-bg text-fg" data-testid="app-root">
      {/* Desktop: fixed sidebar. Phone / tablet (< 1024 px): slide-in menu opened from the top bar. */}
      <div className="hidden lg:flex"><Sidebar role={role} /></div>
      {mobileNav && (
        <div className="fixed inset-0 z-50 flex lg:hidden" data-testid="mobile-nav">
          <div className="h-full max-w-[85vw] shadow-2xl"><Sidebar role={role} mobile /></div>
          <button type="button" aria-label={t('nav.closeMenu')} className="flex-1 bg-black/50" onClick={() => setMobileNav(false)} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar userName={userName} onLogout={onLogout} onOpenPalette={() => setPalette(true)} onOpenNav={() => setMobileNav(true)} />
        <main className="min-h-0 flex-1 overflow-auto p-6">
          <WorkspaceTabs role={role} />
          <Suspense fallback={<p role="status" className="text-muted">{t('common.loading')}</p>}><Outlet /></Suspense>
        </main>
      </div>
      <CommandPalette role={role} open={palette} onOpenChange={setPalette} />
    </div>
  )
}
