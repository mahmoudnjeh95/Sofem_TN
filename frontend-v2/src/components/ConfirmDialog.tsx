import * as Dialog from '@radix-ui/react-dialog'
import { type ReactNode } from 'react'
import { useT } from '../i18n'

export type ConfirmOptions = {
  title?: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  /** `danger` (default for leaving / destructive actions) focuses Cancel; `primary` focuses the confirm button. */
  tone?: 'danger' | 'primary'
}

/**
 * Styled, accessible replacement for window.confirm: Radix dialog (focus trap, Esc cancels, focus returns to
 * where it was), same look as the logout confirmation. Controlled; `children` hold extra inputs (e.g. a reason).
 */
export function ConfirmDialog({ open, onCancel, onConfirm, title, message, confirmLabel, cancelLabel, tone = 'danger', confirmDisabled, children }: {
  open: boolean; onCancel: () => void; onConfirm: () => void
  title: string; message: ReactNode; confirmLabel?: string; cancelLabel?: string; tone?: 'danger' | 'primary'
  confirmDisabled?: boolean; children?: ReactNode
}) {
  const { t } = useT()
  const danger = tone === 'danger'
  return (
    <Dialog.Root open={open} onOpenChange={(o) => { if (!o) onCancel() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-[70] w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-surface p-5 shadow-2xl">
          <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 whitespace-pre-line text-muted">{message}</Dialog.Description>
          {children && <div className="mt-3">{children}</div>}
          <div className="mt-5 flex justify-end gap-3">
            <button type="button" autoFocus={danger} onClick={onCancel} className="rounded-md border border-line px-3 py-2 font-medium hover:border-accent">{cancelLabel ?? t('common.cancel')}</button>
            <button type="button" autoFocus={!danger} disabled={confirmDisabled} onClick={onConfirm}
              className={`rounded-md px-3 py-2 font-semibold text-on-accent disabled:opacity-50 ${danger ? 'bg-danger' : 'bg-accent hover:bg-accent-hover'}`}>{confirmLabel ?? t('confirm.ok')}</button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
