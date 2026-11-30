import { Link, useLocation } from 'react-router-dom'
import { useT } from '../i18n'
import { entryForPath, isTabRoot, itemForPath, visibleGroups } from './nav'
import { badgeLabel, useNavBadges } from './useNavBadges'

/**
 * Tab strip of the workspace owning the current page (e.g. Comptes clients: Créances | Encaissements | …).
 * Shown on the tabs' own list pages only, not on a detail or form under them. Each tab is a link to its own URL.
 */
export function WorkspaceTabs({ role }: { role: string }) {
  const { t } = useT()
  const { pathname } = useLocation()
  const badgeOf = useNavBadges(role)
  const owner = entryForPath(pathname)
  if (!owner?.tabs || !isTabRoot(pathname, owner)) return null
  const entry = visibleGroups(role).flatMap((g) => g.items).find((e) => e.id === owner.id)
  if (!entry?.tabs || entry.tabs.length < 2) return null
  const here = itemForPath(pathname)?.id

  return (
    <nav aria-label={t(entry.labelKey)} data-testid="workspace-tabs" className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="flex items-center gap-2 text-sm font-semibold text-muted">
        <entry.icon size={16} aria-hidden />
        {t(entry.labelKey)}
      </span>
      <ul className="flex flex-wrap gap-1 rounded-lg border border-line bg-surface p-1">
        {entry.tabs.map((tab) => {
          const active = tab.id === here
          const badge = badgeOf(tab)
          const n = badge.n
          return (
            <li key={tab.id}>
              <Link
                to={tab.path}
                aria-current={active ? 'page' : undefined}
                aria-label={badgeLabel(t(tab.tabLabelKey ?? tab.labelKey), badge, t)}
                className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-sm ${
                  active ? 'bg-accent-bg font-semibold text-accent' : 'text-muted hover:bg-surface-3 hover:text-fg'
                }`}
              >
                <tab.icon size={15} aria-hidden />
                {t(tab.tabLabelKey ?? tab.labelKey)}
                {n > 0 && <span aria-hidden className="min-w-5 rounded-full bg-accent px-1.5 text-center text-xs font-semibold text-on-accent">{n > 99 ? '99+' : n}</span>}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
