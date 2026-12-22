import { Command } from 'cmdk'
import * as Dialog from '@radix-ui/react-dialog'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useT } from '../i18n'
import { allItems, visibleGroups, type NavItem } from './nav'
import { readRecents, recordRecent } from './useNavState'
import { readRecentRecords, recordRecentRecord, useRecordSearch, type RecordHit } from './useRecordSearch'
import { Plus } from 'lucide-react'

type Props = { role: string; open: boolean; onOpenChange: (o: boolean) => void }

export function CommandPalette({ role, open, onOpenChange }: Props) {
  const { t } = useT()
  const navigate = useNavigate()
  const groups = visibleGroups(role)
  // Ctrl+K lists every page, workspace tabs included, each tagged with its workspace ("Comptes clients · Encaissements").
  const pages = (g: (typeof groups)[number]) => g.items.flatMap((e) => (e.tabs ? e.tabs.map((tab) => ({ i: tab, ws: t(e.labelKey) })) : [{ i: e as NavItem, ws: '' }]))
  const visible = new Set(groups.flatMap((g) => pages(g).map((p) => p.i.id)))
  const recents = open ? readRecents().map((id) => allItems().find((i) => i.id === id)).filter((i): i is NavItem => !!i && visible.has(i.id)) : []

  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) { setWasOpen(open); if (!open) setQuery('') }
  useEffect(() => { const id = setTimeout(() => setDebounced(query), 250); return () => clearTimeout(id) }, [query])
  const found = useRecordSearch(debounced, open)
  const hits = query.trim().length >= 2 ? (found.data ?? []) : []
  const recentRecords = open && query.trim() === '' ? readRecentRecords() : []
  const goRecord = (h: RecordHit) => {
    recordRecentRecord(h)
    navigate(h.path)
    onOpenChange(false)
  }
  // "New …" from anywhere, for the lists this role can open.
  const CREATE: [string, string, string][] = [['quotes', '/sales/quotes/new', 'quotes.new'], ['orders', '/sales/orders/new', 'orders.new'], ['delivery', '/sales/delivery/new', 'delivery.new'], ['invoices', '/sales/invoices/new', 'invoices.new'], ['workOrders', '/production/work-orders/new', 'wo.new'], ['purchaseOrders', '/purchasing/orders/new', 'po.new']]
  const actions = CREATE.filter(([id]) => visible.has(id))
  const groupCls = '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted'
  const record = (h: RecordHit, prefix = '') => (
    <Command.Item key={prefix + h.id} forceMount={prefix === '' || undefined} value={`${prefix}${h.kind} ${h.label} ${h.sub} ${h.id}`} onSelect={() => goRecord(h)} className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-fg data-[selected=true]:bg-accent-bg data-[selected=true]:text-accent">
      <span className="rounded bg-surface-3 px-1.5 py-0.5 text-xs text-muted">{t(`palette.kind.${h.kind}`)}</span>
      <span className="num">{h.label}</span>
      {h.sub && <span className="ms-auto truncate text-xs text-muted">{h.sub}</span>}
    </Command.Item>
  )

  const go = (i: NavItem) => {
    recordRecent(i.id)
    navigate(i.path)
    onOpenChange(false)
  }
  const entry = (i: NavItem, key = i.id, ws = '') => (
    <Command.Item key={key} value={`${t(i.labelKey)} ${ws} ${key}`} onSelect={() => go(i)} className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-fg data-[selected=true]:bg-accent-bg data-[selected=true]:text-accent">
      <i.icon size={16} aria-hidden />
      <span>{t(i.labelKey)}</span>
      {ws && <span className="ms-auto text-xs text-muted">{ws}</span>}
    </Command.Item>
  )

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-[15%] left-1/2 z-50 w-[min(560px,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-surface-2 shadow-2xl">
          <Dialog.Title className="sr-only">{t('palette.pages')}</Dialog.Title>
          <Command label={t('palette.pages')} shouldFilter>
            <Command.Input value={query} onValueChange={setQuery} placeholder={t('palette.placeholder')} className="w-full border-b border-line bg-transparent px-4 py-3 text-fg outline-none placeholder:text-placeholder" />
            <Command.List className="max-h-80 overflow-auto p-2">
              <Command.Empty className="px-3 py-6 text-center text-muted">{t('palette.empty')}</Command.Empty>
              {found.isFetching && query.trim().length >= 2 && <div role="status" className="px-3 py-2 text-xs text-muted">{t('palette.searching')}</div>}
              {hits.length > 0 && <Command.Group heading={t('palette.records')} className={groupCls}>{hits.map((h) => record(h))}</Command.Group>}
              {recentRecords.length > 0 && <Command.Group heading={t('palette.recentRecords')} className={groupCls}>{recentRecords.map((h) => record(h, 'recent-'))}</Command.Group>}
              {recents.length > 0 && (
                <Command.Group heading={t('nav.recent')} className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted">
                  {recents.map((i) => entry(i, 'recent-' + i.id))}
                </Command.Group>
              )}
              {groups.map((g) => (
                <Command.Group key={g.id} heading={g.labelKey ? t(g.labelKey) : t('nav.home')} className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted">
                  {pages(g).map((p) => entry(p.i, p.i.id, p.ws))}
                </Command.Group>
              ))}
              {actions.length > 0 && (
                <Command.Group heading={t('palette.actions')} className={groupCls}>
                  {actions.map(([id, to, label]) => (
                    <Command.Item key={to} value={`${t(label)} action-${id}`} onSelect={() => { navigate(to); onOpenChange(false) }} className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-fg data-[selected=true]:bg-accent-bg data-[selected=true]:text-accent">
                      <Plus size={16} aria-hidden /><span>{t(label)}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
