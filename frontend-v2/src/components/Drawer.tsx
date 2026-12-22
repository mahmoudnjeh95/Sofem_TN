import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useT } from '../i18n'

type Props = {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  children: ReactNode
  footer?: ReactNode
  /** Tailwind max-width class, default max-w-xl */
  width?: string
  /** Unsaved changes the drawer cannot see by itself (edits outside a <form>). */
  dirty?: boolean
}

/** Right-hand detail panel. Replaces stacked modals: record details, quick edit, previews.
 *  - Escape inside an open dropdown only closes the dropdown, never the whole panel.
 *  - Once something was typed in a form inside the panel, or a text field outside a form still
 *    holds what was typed, closing it with Escape, the overlay or the X asks before discarding. (The panel's own Cancel / Save buttons close it directly.) */
export function Drawer({ open, onOpenChange, title, children, footer, width = 'max-w-xl', dirty: unsaved }: Props) {
  const { t } = useT()
  const dirty = useRef(false)
  // Fields outside a <form>, with the value they had when first focused. An action inside the panel
  // that saves and empties its fields leaves nothing to discard.
  const loose = useRef(new Map<HTMLInputElement | HTMLTextAreaElement, string>())
  useEffect(() => { if (open) { dirty.current = false; loose.current.clear() } }, [open])

  const remember = (e: React.FocusEvent) => {
    const el = e.target as HTMLElement
    const text = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ['text', 'number', 'email', 'tel', 'date'].includes(el.type))
    // Search boxes and dropdowns hold a choice or a filter, not work to lose.
    if (!text || el.closest('form') || el.getAttribute('role') === 'combobox') return
    const field = el as HTMLInputElement
    if (!loose.current.has(field)) loose.current.set(field, field.value)
  }
  const looseEdits = () => [...loose.current].some(([el, was]) => el.isConnected && el.value !== was)

  const markDirty = (e: React.SyntheticEvent) => {
    if ((e.target as HTMLElement | null)?.closest?.('form')) dirty.current = true
  }
  const requestChange = (o: boolean) => {
    if (!o && (dirty.current || unsaved || looseEdits()) && !window.confirm(t('drawer.discardAsk'))) return
    onOpenChange(o)
  }

  return (
    <Dialog.Root open={open} onOpenChange={requestChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            // The dialog hears Escape before the focused field does: leave it to an open combobox.
            if (document.activeElement?.getAttribute('aria-expanded') === 'true') e.preventDefault()
          }}
          onOpenAutoFocus={(e) => {
            // Land on the first form field (not the close button) so typing can start at once.
            const first = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('form input:not([type=hidden]):not([disabled]), form textarea:not([disabled])')
            // data-quiet-focus: a list field takes the focus without unfolding over the fields below it.
            if (first) { e.preventDefault(); first.setAttribute('data-quiet-focus', ''); first.focus(); first.removeAttribute('data-quiet-focus') }
          }}
          onInteractOutside={(e) => { if ((e.target as HTMLElement | null)?.closest?.('[data-toast]')) e.preventDefault() }}
          onFocusCapture={remember}
          onInputCapture={markDirty}
          onChangeCapture={markDirty}
          className={`drawer-in fixed top-0 end-0 z-50 flex h-full w-full ${width} flex-col border-s border-line bg-surface shadow-2xl`}
        >
          <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            <Dialog.Close aria-label={t('drawer.close')} className="rounded-md p-2 text-muted hover:bg-surface-3 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"><X size={18} aria-hidden /></Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-5">{children}</div>
          {footer && <footer className="flex justify-end gap-3 border-t border-line px-5 py-3">{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
