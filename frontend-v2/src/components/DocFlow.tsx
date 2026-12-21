import { Fragment, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronRight, ClipboardList, FilePlus, FileText, PackageCheck, Receipt, ReceiptText, Send, ShoppingCart, Truck, Wallet, type LucideIcon } from 'lucide-react'
import { useT } from '../i18n'
import { api, getSession } from '../lib/api'

type Doc = { id: number; numero: string; statut?: string | null }
export type DocChain = { devis: Doc | null; commande: Doc | null; bls: Doc[]; factures: Doc[]; paye: boolean }
export type DocKind = 'devis' | 'commande' | 'bl' | 'facture'
export type PurchaseChain = { das: Doc[]; dps: Doc[]; bcs: Doc[]; brs: Doc[]; fas: Doc[]; paye: boolean }
export type PurchaseKind = 'da' | 'dp' | 'bc' | 'br' | 'fa'

/** Roles allowed by GET /api/document-chain (routes/document_chain.py). Others never ask, and see no bar. */
const SALES = new Set(['ADMIN', 'MANAGER', 'FINANCE'])
const PURCHASE = new Set(['ADMIN', 'MANAGER', 'FINANCE', 'WAREHOUSE_MANAGER'])
const CANCELLED = new Set(['ANNULEE', 'ANNULE', 'CANCELLED', 'REFUSE', 'REJETEE'])

/** One step of a flow bar. `path` + id links a document; without a path the numbers are plain text. */
type Step = { key: string; icon: LucideIcon; label: string; docs: Doc[]; done: boolean; path?: string; paid?: boolean; payHref?: string }

const live = (d: Doc[] = []) => d.filter((x) => !CANCELLED.has(String(x.statut ?? '')))
const one = (d: Doc | null) => (d ? [d] : [])
const step = (key: string, icon: LucideIcon, label: string, docs: Doc[], path?: string): Step =>
  ({ key, icon, label, docs, path, done: live(docs).length > 0 })

function useChain<T>(url: string, key: unknown[], roles: Set<string>, id: number) {
  const allowed = roles.has((getSession()?.role ?? '').toUpperCase())
  const data = useQuery({ queryKey: key, queryFn: () => api<T>(url), enabled: allowed && Number.isFinite(id), retry: false }).data
  // Anything but an object (an unexpected answer) shows no bar rather than breaking the page.
  return data && typeof data === 'object' && !Array.isArray(data) ? data : undefined
}

/**
 * Where this sales document stands in the flow quote → order → delivery → invoice → paid.
 * Each step names its document(s) and links to them; the page's own step is highlighted.
 * Shows nothing while loading, on error, or for roles that cannot read the chain.
 */
export function DocFlow({ kind, id }: { kind: DocKind; id: number }) {
  const { t } = useT()
  const data = useChain<DocChain>(`/api/document-chain/${kind}/${id}`, ['document-chain', kind, id], SALES, id)
  if (!data) return null
  return (
    <FlowBar current={kind} id={id} steps={[
      step('devis', FileText, t('flow.quote'), one(data.devis), '/sales/quotes/'),
      step('commande', ClipboardList, t('flow.order'), one(data.commande), '/sales/orders/'),
      step('bl', Truck, t('flow.delivery'), data.bls ?? [], '/sales/delivery/'),
      step('facture', Receipt, t('flow.invoice'), data.factures ?? [], '/sales/invoices/'),
      { key: 'paye', icon: Wallet, label: t('flow.paid'), docs: [], done: !!data.paye, paid: true, payHref: '/sales/collections' },
    ]} />
  )
}

/**
 * The same bar for purchasing: request → request for quote → purchase order → receipt → supplier invoice → paid.
 * Purchase requests have no page of their own, so their numbers link to the requests list.
 */
export function PurchaseFlow({ kind, id }: { kind: PurchaseKind; id: number }) {
  const { t } = useT()
  const data = useChain<PurchaseChain>(`/api/document-chain/achat/${kind}/${id}`, ['document-chain', 'achat', kind, id], PURCHASE, id)
  if (!data) return null
  return (
    <FlowBar current={kind} id={id} steps={[
      step('da', FilePlus, t('flow.request'), data.das ?? []),
      step('dp', Send, t('flow.rfq'), data.dps ?? [], '/purchasing/rfq/'),
      step('bc', ShoppingCart, t('flow.purchaseOrder'), data.bcs ?? [], '/purchasing/orders/'),
      step('br', PackageCheck, t('flow.receipt'), data.brs ?? [], '/purchasing/receipts/'),
      step('fa', ReceiptText, t('flow.supplierInvoice'), data.fas ?? [], '/purchasing/invoices/'),
      { key: 'paye', icon: Wallet, label: t('flow.paid'), docs: [], done: !!data.paye, paid: true, payHref: '/purchasing/payments' },
    ]} />
  )
}

function FlowBar({ steps, current, id }: { steps: Step[]; current: string; id: number }) {
  const { t } = useT()
  // Phones: the steps wrap into two columns, so none is cut off. In between (tablets), the bar can still
  // scroll sideways: bring this document's step into view.
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    const nav = bar.current
    const here = nav?.querySelector<HTMLElement>('[aria-current="step"]')
    if (nav && here && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, here.offsetLeft - 16)
  }, [steps.length])

  return (
    <nav ref={bar} aria-label={t('flow.title')} className="relative mb-5 overflow-x-auto rounded-xl border border-line bg-surface">
      <ol className="grid grid-cols-2 items-stretch sm:flex sm:min-w-max">
        {steps.map((s, i) => {
          const here = s.key === current
          const Icon = s.done && !here ? Check : s.icon
          // Whole tile is a link: first live document (else first one) of the step, or the payments page.
          const target = s.docs.length ? live(s.docs)[0] ?? s.docs[0] : null
          const href = here ? undefined : s.paid ? s.payHref : s.path && target ? s.path + target.id : undefined
          const ring = here ? 'bg-accent text-on-accent' : s.done ? 'bg-success-bg text-success' : 'bg-surface-3 text-muted'
          return (
            <Fragment key={s.key}>
              {i > 0 && <li aria-hidden className="hidden items-center text-line sm:flex"><ChevronRight size={18} className={steps[i - 1].done ? 'text-success' : 'text-muted/50'} /></li>}
              <li aria-current={here ? 'step' : undefined} className={`relative flex min-w-0 items-center gap-2.5 px-3 py-2.5 ${here ? 'bg-accent-bg' : href ? 'transition-colors hover:bg-surface-3' : ''}`}>
                <span className={`grid size-7 shrink-0 place-items-center rounded-full ${ring}`}><Icon size={14} aria-hidden /></span>
                <span className="min-w-0 leading-tight">
                  <span className={`block text-xs font-semibold ${here ? 'text-accent' : s.done ? 'text-fg' : 'text-muted'}`}>
                    {href ? <Link to={href} className="after:absolute after:inset-0 focus-visible:underline">{s.label}</Link> : s.label}
                    <span className="sr-only"> : {here ? t('flow.current') : s.done ? t('flow.done') : t('flow.todo')}</span>
                  </span>
                  <StepDocs step={s} here={here} id={id} />
                </span>
              </li>
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}

function StepDocs({ step, here, id }: { step: Step; here: boolean; id: number }) {
  const { t } = useT()
  if (step.paid) return <span className="block text-xs text-muted">{step.done ? t('flow.paidYes') : '—'}</span>
  if (step.docs.length === 0) return <span className="block text-xs text-muted">—</span>
  const shown = step.docs.slice(0, 2)
  return (
    <span className="num block text-xs">
      {shown.map((d, i) => {
        const voided = CANCELLED.has(String(d.statut ?? ''))
        return (
          <Fragment key={d.id}>
            {i > 0 && ', '}
            {here && d.id === id
              ? <span className="font-semibold text-accent">{d.numero}</span>
              : step.path
                ? <Link to={step.path + d.id} className={`relative z-10 hover:underline ${voided ? 'text-muted line-through' : 'text-accent'}`}>{d.numero}</Link>
                : <span className={voided ? 'text-muted line-through' : 'text-fg'}>{d.numero}</span>}
          </Fragment>
        )
      })}
      {step.docs.length > 2 && <span className="text-muted"> +{step.docs.length - 2}</span>}
    </span>
  )
}
