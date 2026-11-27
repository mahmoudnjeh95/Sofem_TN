import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useT } from '../i18n'

type Props = {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  children: ReactNode
  footer?: ReactNode
  /** Tailwind max-width class, default max-w-xl */
  width?: string
}

/** Right-hand detail panel. Replaces stacked modals: record details, quick edit, previews. */
export function Drawer({ open, onOpenChange, title, children, footer, width = 'max-w-xl' }: Props) {
  const { t } = useT()
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content aria-describedby={undefined} className={`drawer-in fixed top-0 right-0 z-50 flex h-full w-full ${width} flex-col border-l border-line bg-surface shadow-2xl`}>
          <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            <Dialog.Close aria-label={t('drawer.close')} className="rounded-md p-2 text-muted hover:bg-surface-3 hover:text-fg"><X size={18} /></Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-auto p-5">{children}</div>
          {footer && <footer className="flex justify-end gap-3 border-t border-line px-5 py-3">{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
