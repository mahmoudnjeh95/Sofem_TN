import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useT } from '../i18n'

const ROWS: [string, string][] = [
  ['Ctrl K', 'help.kbd.palette'],
  ['/', 'help.kbd.search'],
  ['N', 'help.kbd.new'],
  ['?', 'help.kbd.help'],
  ['Enter / ↑ ↓', 'help.kbd.grid'],
  ['Ctrl Delete', 'help.kbd.delRow'],
  ['Esc', 'help.kbd.close'],
]

/** "?" cheat sheet of keyboard shortcuts. */
export function ShortcutsHelp({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useT()
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-[15%] start-1/2 z-50 w-[min(460px,92vw)] -translate-x-1/2 rounded-xl border border-line bg-surface-2 p-5 shadow-2xl rtl:translate-x-1/2">
          <div className="mb-3 flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold">{t('help.kbd.title')}</Dialog.Title>
            <Dialog.Close aria-label={t('drawer.close')} className="rounded-md p-2 text-muted hover:bg-surface-3 hover:text-fg"><X size={18} /></Dialog.Close>
          </div>
          <dl className="space-y-2">
            {ROWS.map(([k, label]) => (
              <div key={k} className="flex items-center justify-between gap-4">
                <dt><kbd className="rounded border border-line bg-surface px-2 py-0.5 text-sm">{k}</kbd></dt>
                <dd className="text-muted">{t(label)}</dd>
              </div>
            ))}
          </dl>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
