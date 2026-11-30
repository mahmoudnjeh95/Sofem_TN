import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Star } from 'lucide-react'
import { useT } from '../i18n'
import { allItems, itemForPath, visibleGroups, type NavItem } from './nav'
import { useFavorites, useFolded } from './useNavState'

/** `mobile`: rendered inside the phone/tablet slide-in menu — always expanded, no collapse toggle. */
export function Sidebar({ role, mobile = false }: { role: string; mobile?: boolean }) {
  const { t } = useT()
  const [collapsedPref, setCollapsed] = useState(() => localStorage.getItem('sofem-sidebar-collapsed') === '1')
  const collapsed = mobile ? false : collapsedPref
  const { favs, toggle: toggleFav } = useFavorites()
  const { pathname } = useLocation()
  const groups = visibleGroups(role)
  const { folded, toggle: toggleFold, unfold } = useFolded(groups.filter((g) => !g.items.some((i) => i.id === itemForPath(pathname)?.id)).map((g) => g.id))
  const firstPath = useRef(pathname)
  useEffect(() => {
    if (pathname === firstPath.current) return
    firstPath.current = pathname
    const here = itemForPath(pathname)
    const g = groups.find((x) => x.items.some((i) => i.id === here?.id))
    if (g) unfold(g.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
  const visible = new Set(groups.flatMap((g) => g.items.map((i) => i.id)))
  const favItems = favs.map((id) => allItems().find((i) => i.id === id)).filter((i): i is NavItem => !!i && visible.has(i.id))

  const toggleCollapsed = () => {
    const next = !collapsedPref
    localStorage.setItem('sofem-sidebar-collapsed', next ? '1' : '0')
    setCollapsed(next)
  }

  const row = (i: NavItem) => {
    const pinned = favs.includes(i.id)
    return (
      <li key={i.id} className="group relative">
        <NavLink
          to={i.path}
          end={i.path === '/'}
          title={collapsed ? t(i.labelKey) : undefined}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-md px-3 py-2 ${collapsed ? 'justify-center' : ''} ${
              isActive ? 'bg-accent-bg font-semibold text-accent' : 'text-fg hover:bg-surface-3'
            }`
          }
        >
          <i.icon size={18} aria-hidden className="shrink-0" />
          {!collapsed && <span className="truncate">{t(i.labelKey)}</span>}
          {collapsed && <span className="sr-only">{t(i.labelKey)}</span>}
        </NavLink>
        {!collapsed && (
          <button
            type="button"
            aria-label={pinned ? t('nav.unpin') : t('nav.pin')}
            aria-pressed={pinned}
            onClick={() => toggleFav(i.id)}
            className={`absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted hover:text-accent focus:opacity-100 ${pinned ? 'opacity-100 text-accent' : 'opacity-0 group-hover:opacity-100'}`}
          >
            <Star size={14} fill={pinned ? 'currentColor' : 'none'} />
          </button>
        )}
      </li>
    )
  }

  return (
    <nav
      aria-label="Menu"
      data-collapsed={collapsed}
      className={`flex h-full shrink-0 flex-col overflow-y-auto border-r border-line bg-surface ${collapsed ? 'w-16' : 'w-64'}`}
    >
      <div className={`flex items-center p-3 ${collapsed ? 'justify-center' : 'justify-between'}`}>
        {!collapsed && <span className="text-lg font-bold tracking-tight">Sofem</span>}
        <button
          type="button"
          aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
          onClick={toggleCollapsed}
          className="rounded-md p-2 text-muted hover:bg-surface-3 hover:text-fg"
        >
          {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>

      {favItems.length > 0 && !collapsed && (
        <section role="region" aria-label={t('nav.favorites')} className="px-2 pb-2">
          <h2 className="px-3 py-1 text-xs font-semibold text-muted">{t('nav.favorites')}</h2>
          <ul>{favItems.map((i) => <FavRow key={i.id} item={i} />)}</ul>
        </section>
      )}

      {groups.map((g) => {
        const isFolded = !collapsed && folded.includes(g.id)
        return (
          <section key={g.id} className="px-2 pb-1">
            {!collapsed && (
              <button
                type="button"
                aria-expanded={!isFolded}
                onClick={() => toggleFold(g.id)}
                className="flex w-full items-center justify-between rounded-md px-3 py-1.5 text-xs font-semibold text-muted hover:text-fg"
              >
                <span>{t(g.labelKey)}</span>
                <ChevronDown size={14} aria-hidden className={isFolded ? '-rotate-90' : ''} />
              </button>
            )}
            {!isFolded && <ul>{g.items.map(row)}</ul>}
          </section>
        )
      })}
    </nav>
  )

  function FavRow({ item }: { item: NavItem }) {
    return row(item)
  }
}
