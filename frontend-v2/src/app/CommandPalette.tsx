import { Command } from 'cmdk'
import * as Dialog from '@radix-ui/react-dialog'
import { useNavigate } from 'react-router-dom'
import { useT } from '../i18n'
import { allItems, visibleGroups, type NavItem } from './nav'
import { readRecents, recordRecent } from './useNavState'

type Props = { role: string; open: boolean; onOpenChange: (o: boolean) => void }

export function CommandPalette({ role, open, onOpenChange }: Props) {
  const { t } = useT()
  const navigate = useNavigate()
  const groups = visibleGroups(role)
  const visible = new Set(groups.flatMap((g) => g.items.map((i) => i.id)))
  const recents = open ? readRecents().map((id) => allItems().find((i) => i.id === id)).filter((i): i is NavItem => !!i && visible.has(i.id)) : []

  const go = (i: NavItem) => {
    recordRecent(i.id)
    navigate(i.path)
    onOpenChange(false)
  }
  const entry = (i: NavItem, key = i.id) => (
    <Command.Item key={key} value={`${t(i.labelKey)} ${key}`} onSelect={() => go(i)} className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-fg data-[selected=true]:bg-accent-bg data-[selected=true]:text-accent">
      <i.icon size={16} aria-hidden />
      <span>{t(i.labelKey)}</span>
    </Command.Item>
  )

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-[15%] left-1/2 z-50 w-[min(560px,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-surface-2 shadow-2xl">
          <Dialog.Title className="sr-only">{t('palette.pages')}</Dialog.Title>
          <Command label={t('palette.pages')}>
            <Command.Input placeholder={t('palette.placeholder')} className="w-full border-b border-line bg-transparent px-4 py-3 text-fg outline-none placeholder:text-placeholder" />
            <Command.List className="max-h-80 overflow-auto p-2">
              <Command.Empty className="px-3 py-6 text-center text-muted">{t('palette.empty')}</Command.Empty>
              {recents.length > 0 && (
                <Command.Group heading={t('nav.recent')} className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted">
                  {recents.map((i) => entry(i, 'recent-' + i.id))}
                </Command.Group>
              )}
              {groups.map((g) => (
                <Command.Group key={g.id} heading={t(g.labelKey)} className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted">
                  {g.items.map((i) => entry(i))}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
