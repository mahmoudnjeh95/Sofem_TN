import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Boxes, ChevronDown, Factory, Landmark, PanelLeftClose, PanelLeftOpen, Settings, ShoppingCart, Star, TrendingUp, UsersRound, type LucideIcon } from 'lucide-react'
import { useT } from '../i18n'
import { entryForPath, findNav, itemForPath, visibleGroups, type NavEntry, type NavGroup, type NavItem } from './nav'
import { useFavorites, useFolded } from './useNavState'
import { badgeLabel, sumBadges, useNavBadges } from './useNavBadges'

/** Icon in front of each module title, so the folded menu can be scanned at a glance. */
const GROUP_ICON: Record<string, LucideIcon> = {
  sales: TrendingUp, production: Factory, purchasing: ShoppingCart, stock: Boxes, finance: Landmark, people: UsersRound, admin: Settings,
}

/** The menu group a role works in most: open by default on its dashboard. */
const HOME_GROUP: Record<string, string> = {
  ADMIN: 'sales', MANAGER: 'sales', FINANCE: 'finance', CHEF_ATELIER: 'production', SUPERVISOR: 'production',
  QUALITY_MANAGER: 'production', WAREHOUSE_MANAGER: 'stock',
}

/** `mobile`: rendered inside the phone/tablet slide-in menu — always expanded, no collapse toggle. */
export function Sidebar({ role, mobile = false }: { role: string; mobile?: boolean }) {
  const { t } = useT()
  const [collapsedPref, setCollapsed] = useState(() => localStorage.getItem('sofem-sidebar-collapsed') === '1')
  const collapsed = mobile ? false : collapsedPref
  const { favs, toggle: toggleFav } = useFavorites()
  const badgeOf = useNavBadges(role)
  const { pathname } = useLocation()
  const groups = visibleGroups(role)
  const foldable = groups.filter((g) => g.labelKey !== null).map((g) => g.id)
  const groupOf = (path: string) => {
    const here = entryForPath(path)
    return groups.find((g) => g.items.some((e) => e.id === here?.id))
  }
  // First visit (nothing saved yet): open the group of the current page, or on the dashboard the role's main group.
  const here = groupOf(pathname)
  const openFirst = !here ? undefined : here.labelKey !== null ? here.id : HOME_GROUP[role.toUpperCase()]
  const { folded, toggle: toggleFold, only } = useFolded(foldable.filter((id) => id !== openFirst))
  // Accordion: moving to a page of another group opens that group and folds the rest.
  const lastGroup = useRef(groupOf(pathname)?.id)
  useEffect(() => {
    const g = groupOf(pathname)
    if (!g || g.id === lastGroup.current) return
    lastGroup.current = g.id
    if (g.labelKey !== null) only(g.id, foldable)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  const visible = new Set(groups.flatMap((g) => g.items.flatMap((e) => [e.id, ...(e.tabs ?? []).map((x) => x.id)])))
  const favItems = favs.map(findNav).filter((i): i is NavItem => !!i && visible.has(i.id))
  const activeIds = new Set([entryForPath(pathname)?.id, itemForPath(pathname)?.id])

  const toggleCollapsed = () => {
    const next = !collapsedPref
    localStorage.setItem('sofem-sidebar-collapsed', next ? '1' : '0')
    setCollapsed(next)
  }
  const onHeader = (g: NavGroup) => (folded.includes(g.id) ? only(g.id, foldable) : toggleFold(g.id))

  const row = (i: NavItem | NavEntry) => {
    const pinned = favs.includes(i.id)
    const active = activeIds.has(i.id)
    const badge = badgeOf(i)
    const n = badge.n
    return (
      <li key={i.id} className="group relative">
        <Link
          to={i.path}
          aria-current={active ? 'page' : undefined}
          aria-label={badgeLabel(t(i.labelKey), badge, t)}
          title={collapsed ? t(i.labelKey) : undefined}
          className={`relative flex items-center gap-3 rounded-md px-3 py-2 ${collapsed ? 'justify-center' : ''} ${
            active ? 'bg-accent-bg font-semibold text-accent before:absolute before:inset-y-1.5 before:start-0 before:w-[3px] before:rounded-full before:bg-accent' : 'text-fg hover:bg-surface-3'
          }`}
        >
          <span className="relative shrink-0">
            <i.icon size={18} aria-hidden />
            {collapsed && n > 0 && <span aria-hidden className="absolute -top-1 -end-1 size-2 rounded-full bg-accent" />}
          </span>
          {!collapsed && <span className="truncate">{t(i.labelKey)}</span>}
          {collapsed && <span className="sr-only">{t(i.labelKey)}</span>}
          {!collapsed && n > 0 && (
            <span aria-hidden data-testid={`badge-${i.id}`} className={`ms-auto min-w-5 rounded-full bg-accent px-1.5 text-center text-xs font-semibold text-on-accent ${pinned ? 'me-6' : 'group-hover:me-6'}`}>
              {n > 99 ? '99+' : n}
            </span>
          )}
        </Link>
        {!collapsed && (
          <button
            type="button"
            aria-label={pinned ? t('nav.unpin') : t('nav.pin')}
            aria-pressed={pinned}
            onClick={() => toggleFav(i.id)}
            className={`absolute top-1/2 end-2 -translate-y-1/2 rounded p-1 text-muted hover:text-accent focus:opacity-100 ${pinned ? 'opacity-100 text-accent' : 'opacity-0 group-hover:opacity-100'}`}
          >
            <Star size={14} fill={pinned ? 'currentColor' : 'none'} />
          </button>
        )}
      </li>
    )
  }

  /** Document flow first, then master data below a thin divider. */
  const rows = (items: NavEntry[]) => {
    const firstMaster = items.findIndex((e) => e.master)
    return items.flatMap((e, idx) => (idx === firstMaster && idx > 0
      ? [<li key={`div-${e.id}`} role="separator" aria-hidden className="mx-3 my-1 border-t border-line" />, row(e)]
      : [row(e)]))
  }

  return (
    <nav
      aria-label={t('nav.mainMenu')}
      data-collapsed={collapsed}
      className={`relative flex h-full shrink-0 flex-col overflow-y-auto border-e border-line bg-surface ${collapsed ? 'w-16' : 'w-64'}`}
    >
      {/* Brand line: the logo's red fading into the app's accent. */}
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-brand via-brand/70 to-accent" />
      <div className={`flex items-center p-3 ${collapsed ? 'flex-col gap-2' : 'justify-between'}`}>
        <Link to="/" aria-label="Sofem" className="flex items-center gap-2 rounded-md">
          <img
            src={`${import.meta.env.BASE_URL}sofem-logo.png`}
            alt=""
            className="h-9 w-auto shrink-0 rounded-md bg-white p-0.5"
          />
          {!collapsed && <span className="text-lg font-bold tracking-tight">Sofem</span>}
        </Link>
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
          <ul>{favItems.map(row)}</ul>
        </section>
      )}

      {groups.map((g) => {
        const isFolded = !collapsed && g.labelKey !== null && folded.includes(g.id)
        // A folded group carries its rows' counts on its header, so nothing to do hides in a closed group.
        const sum = isFolded ? sumBadges(g.items.map(badgeOf)) : { n: 0, parts: [] }
        const GroupIcon = GROUP_ICON[g.id]
        return (
          <section key={g.id} className="px-2 pb-1">
            {!collapsed && g.labelKey !== null && (
              <button
                type="button"
                aria-expanded={!isFolded}
                aria-label={badgeLabel(t(g.labelKey), sum, t)}
                onClick={() => onHeader(g)}
                className={`mt-1 flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-semibold hover:bg-surface-3 ${isFolded ? 'text-muted hover:text-fg' : 'text-fg'}`}
              >
                {GroupIcon && <GroupIcon size={16} aria-hidden className={isFolded ? '' : 'text-accent'} />}
                <span>{t(g.labelKey)}</span>
                {sum.n > 0 && (
                  <span aria-hidden data-testid={`badge-group-${g.id}`} className="min-w-5 rounded-full bg-accent px-1.5 text-center text-xs font-semibold text-on-accent">
                    {sum.n > 99 ? '99+' : sum.n}
                  </span>
                )}
                <ChevronDown size={14} aria-hidden className={`ms-auto ${isFolded ? '-rotate-90' : ''}`} />
              </button>
            )}
            {!isFolded && <ul>{rows(g.items)}</ul>}
          </section>
        )
      })}
    </nav>
  )
}
