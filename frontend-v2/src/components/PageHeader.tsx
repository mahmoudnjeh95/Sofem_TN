import { Children, Fragment, cloneElement, isValidElement, useState, type ReactElement, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import * as Popover from '@radix-ui/react-popover'
import { ArrowLeft, MoreHorizontal } from 'lucide-react'
import { useT } from '../i18n'
import { usePhone } from '../lib/useMediaQuery'

type El = ReactElement<{ className?: string; children?: ReactNode; onClick?: unknown }>

/** The action buttons as a flat list: fragments opened, `false` / `null` (hidden actions) dropped. */
function flatten(node: ReactNode): El[] {
  return Children.toArray(node).flatMap((c) =>
    isValidElement(c) && c.type === Fragment ? flatten((c as El).props.children) : isValidElement(c) ? [c as El] : [])
}
const isPrimary = (el: El) => /\bbg-accent\b/.test(el.props.className ?? '')

/**
 * Page title row. `back` adds a "← Retour : <list>" link above the title (detail and form pages).
 * On phones, when there are more than two actions, the main (filled) ones stay and the others go
 * under a "⋯" menu, so the buttons do not fill half the screen.
 */
export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: string; actions?: ReactNode; back?: { to: string; label: string } }) {
  const { t } = useT()
  const phone = usePhone()
  const items = flatten(actions)
  let shown: ReactNode = actions
  if (phone && items.length > 2) {
    const main = items.filter(isPrimary)
    const keep = main.length ? main : items.slice(0, 1)
    shown = <>{keep}<MoreActions items={items.filter((el) => !keep.includes(el))} /></>
  }
  return (
    <div className="mb-5">
      {back && (
        <Link to={back.to} className="mb-1 inline-flex min-h-10 items-center gap-1 text-sm text-muted hover:text-accent sm:mb-2 sm:min-h-0">
          <ArrowLeft size={14} aria-hidden />{t('common.backTo', { page: back.label })}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{shown}</div>}
      </div>
    </div>
  )
}

function MoreActions({ items }: { items: El[] }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label={t('common.moreActions')} className="grid size-10 place-items-center rounded-md border border-line bg-surface text-fg hover:border-accent">
        <MoreHorizontal size={18} aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        {/* A click on any action closes the menu (the action's own dialogs live in the page, not here). */}
        <Popover.Content align="end" sideOffset={6} onClick={() => setOpen(false)}
          className="anim-scale-in z-50 flex w-60 flex-col gap-1 rounded-xl border border-line bg-surface-2 p-2 text-fg shadow-2xl">
          {items.map((el, i) => cloneElement(el, { key: el.key ?? i, className: `${el.props.className ?? ''} w-full justify-start text-start` }))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
