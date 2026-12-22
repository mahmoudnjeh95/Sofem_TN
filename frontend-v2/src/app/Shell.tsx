import { SavedToast } from '../components/SavedToast'
import { Suspense, useEffect, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { CommandPalette } from './CommandPalette'
import { WorkspaceTabs } from './WorkspaceTabs'
import { itemForPath } from './nav'
import { ShortcutsHelp } from './ShortcutsHelp'
import { NEW_ROUTES, newPathFor, useShortcuts } from './useShortcuts'
import { recordRecent } from './useNavState'
import { useT } from '../i18n'
import { ChangePasswordDrawer } from '../auth/ChangePasswordDrawer'
import { TruncationNotice } from '../components/TruncationNotice'
import { MfaDrawer } from '../auth/MfaDrawer'
import { MfaReminder } from '../auth/MfaReminder'
import { useOnChange } from '../lib/useOnChange'

export function Shell({ role, userName, username, onLogout }: { role: string; userName?: string; username?: string; onLogout?: () => void }) {
  const { t } = useT()
  const [palette, setPalette] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const [mfaOpen, setMfaOpen] = useState(false)
  const [help, setHelp] = useState(false)
  const navigate = useNavigate()
  const { pathname, state } = useLocation()
  useShortcuts({
    onSearch: () => setPalette(true),
    onHelp: () => setHelp(true),
    onNew: () => { const to = newPathFor(pathname, NEW_ROUTES); if (to) navigate(to) },
  })
  const denied = (state as { denied?: string } | null)?.denied
  useOnChange([pathname], () => setMobileNav(false))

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
    // Tabs and history entries can be told apart.
    document.title = hit ? `${t(`nav.i.${hit.id}`)} · Sofem` : 'Sofem'
  }, [pathname, t])

  return (
    <div className="flex h-full bg-bg text-fg" data-testid="app-root">
      <a href="#main" className="sr-only rounded-md bg-accent px-3 py-2 text-on-accent focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-[80]">{t('nav.skip')}</a>
      {/* Desktop: fixed sidebar. Phone / tablet (< 1024 px): slide-in menu opened from the top bar. */}
      <div className="hidden lg:flex"><Sidebar role={role} /></div>
      {/* A dialog: focus stays inside, Escape closes it and focus returns to the menu button. */}
      <Dialog.Root open={mobileNav} onOpenChange={setMobileNav}>
        <Dialog.Portal>
          <Dialog.Content aria-describedby={undefined} className="fixed inset-0 z-50 flex outline-none lg:hidden" data-testid="mobile-nav">
            <Dialog.Title className="sr-only">{t('nav.mainMenu')}</Dialog.Title>
            <div className="h-full max-w-[85vw] shadow-2xl"><Sidebar role={role} mobile /></div>
            <button type="button" aria-label={t('nav.closeMenu')} className="flex-1 bg-black/50" onClick={() => setMobileNav(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <div className="flex min-w-0 flex-1 flex-col">
        <SavedToast />
        <Topbar userName={userName} role={role} onLogout={onLogout} onOpenPalette={() => setPalette(true)} onOpenNav={() => setMobileNav(true)} onChangePassword={onLogout ? () => setPwOpen(true) : undefined} onOpenMfa={onLogout ? () => setMfaOpen(true) : undefined} />
        <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-auto p-6">
          <WorkspaceTabs role={role} />
          <Suspense fallback={<PageSkeleton label={t('common.loading')} />}>
            {/* Each page fades in on navigation (skipped under reduced motion). */}
            {denied && <p role="alert" className="mb-4 rounded-md bg-warning-bg px-4 py-3 text-warning">{t('nav.denied')}</p>}
            <TruncationNotice />
            {onLogout && <MfaReminder onSetup={() => setMfaOpen(true)} />}
            <div key={pathname} className="page-in"><Outlet /></div>
          </Suspense>
        </main>
      </div>
      <CommandPalette role={role} open={palette} onOpenChange={setPalette} />
      <ShortcutsHelp open={help} onOpenChange={setHelp} />
      <ChangePasswordDrawer open={pwOpen} onOpenChange={setPwOpen} username={username} />
      {onLogout && <MfaDrawer open={mfaOpen} onOpenChange={setMfaOpen} />}
    </div>
  )
}

function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <div className="skeleton h-8 w-64" />
      <div className="skeleton h-10 w-full" />
      <div className="space-y-2">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-9 w-full" />)}</div>
    </div>
  )
}
