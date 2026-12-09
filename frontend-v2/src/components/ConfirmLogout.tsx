import * as Dialog from '@radix-ui/react-dialog'
import { LogOut } from 'lucide-react'
import { useState } from 'react'
import { useT } from '../i18n'

/** "Log out?" confirmation (a misclick must not end the session). */
export function LogoutConfirm({ open, onOpenChange, onLogout }: { open: boolean; onOpenChange: (o: boolean) => void; onLogout: () => void }) {
  const { t } = useT()
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-surface p-5 shadow-2xl">
          <Dialog.Title className="text-lg font-semibold">{t('logout.title')}</Dialog.Title>
          <Dialog.Description className="mt-2 text-muted">{t('logout.ask')}</Dialog.Description>
          <div className="mt-5 flex justify-end gap-3">
            <Dialog.Close asChild>
              <button type="button" autoFocus className="rounded-md border border-line px-3 py-2 font-medium hover:border-accent">{t('common.cancel')}</button>
            </Dialog.Close>
            <button type="button" onClick={() => { onOpenChange(false); onLogout() }} className="inline-flex items-center gap-2 rounded-md bg-danger px-3 py-2 font-semibold text-on-accent">
              <LogOut size={16} aria-hidden />{t('logout.confirm')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** Icon button that logs out after the confirmation. */
export function LogoutButton({ onLogout, className, size = 16 }: { onLogout: () => void; className: string; size?: number }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" aria-label={t('common.logout')} title={t('common.logout')} className={className} onClick={() => setOpen(true)}><LogOut size={size} /></button>
      <LogoutConfirm open={open} onOpenChange={setOpen} onLogout={onLogout} />
    </>
  )
}
