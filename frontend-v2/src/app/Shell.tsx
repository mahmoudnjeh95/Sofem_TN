import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { CommandPalette } from './CommandPalette'
import { allItems } from './nav'
import { recordRecent } from './useNavState'

export function Shell({ role, userName, onLogout }: { role: string; userName?: string; onLogout?: () => void }) {
  const [palette, setPalette] = useState(false)
  const { pathname } = useLocation()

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
    const hit = allItems().find((i) => i.path === pathname)
    if (hit) recordRecent(hit.id)
  }, [pathname])

  return (
    <div className="flex h-full bg-bg text-fg" data-testid="app-root">
      <Sidebar role={role} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar userName={userName} onLogout={onLogout} onOpenPalette={() => setPalette(true)} />
        <main className="min-h-0 flex-1 overflow-auto p-6">
          <Outlet />
        </main>
      </div>
      <CommandPalette role={role} open={palette} onOpenChange={setPalette} />
    </div>
  )
}
