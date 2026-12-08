import { Fragment, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronRight, ClipboardList, FileText, Receipt, Truck, Wallet, type LucideIcon } from 'lucide-react'
import { useT } from '../i18n'
import { api, getSession } from '../lib/api'

type Doc = { id: number; numero: string; statut?: string | null }
export type DocChain = { devis: Doc | null; commande: Doc | null; bls: Doc[]; factures: Doc[]; paye: boolean }
export type DocKind = 'devis' | 'commande' | 'bl' | 'facture'

/** Roles allowed by GET /api/document-chain (routes/document_chain.py). Others never ask, and see no bar. */
const SALES = new Set(['ADMIN', 'MANAGER', 'FINANCE'])
const PATH: Record<DocKind, string> = { devis: '/sales/quotes/', commande: '/sales/orders/', bl: '/sales/delivery/', facture: '/sales/invoices/' }
const CANCELLED = new Set(['ANNULEE', 'ANNULE', 'CANCELLED', 'REFUSE'])

type Step = { key: string; kind?: DocKind; icon: LucideIcon; label: string; docs: Doc[]; done: boolean }

/**
 * Where this sales document stands in the flow quote → order → delivery → invoice → paid.
 * Each step names its document(s) and links to them; the page's own step is highlighted.
 * Shows nothing while loading, on error, or for roles that cannot read the chain.
 */
export function DocFlow({ kind, id }: { kind: DocKind; id: number }) {
  const { t } = useT()
  const allowed = SALES.has((getSession()?.role ?? '').toUpperCase())
  const { data } = useQuery({
    queryKey: ['document-chain', kind, id],
    queryFn: () => api<DocChain>(`/api/document-chain/${kind}/${id}`),
    enabled: allowed && Number.isFinite(id),
    retry: false,
  })
  // On narrow screens the bar scrolls sideways: bring this document's step into view.
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    const nav = bar.current
    const here = nav?.querySelector<HTMLElement>('[aria-current="step"]')
    if (nav && here && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, here.offsetLeft - 16)
  }, [data])
  if (!data) return null

  const live = (d: Doc[]) => d.filter((x) => !CANCELLED.has(String(x.statut ?? '')))
  const one = (d: Doc | null) => (d ? [d] : [])
  const steps: Step[] = [
    { key: 'devis', kind: 'devis', icon: FileText, label: t('flow.quote'), docs: one(data.devis), done: live(one(data.devis)).length > 0 },
    { key: 'commande', kind: 'commande', icon: ClipboardList, label: t('flow.order'), docs: one(data.commande), done: live(one(data.commande)).length > 0 },
    { key: 'bl', kind: 'bl', icon: Truck, label: t('flow.delivery'), docs: data.bls, done: live(data.bls).length > 0 },
    { key: 'facture', kind: 'facture', icon: Receipt, label: t('flow.invoice'), docs: data.factures, done: live(data.factures).length > 0 },
    { key: 'paye', icon: Wallet, label: t('flow.paid'), docs: [], done: data.paye },
  ]

  return (
    <nav ref={bar} aria-label={t('flow.title')} className="relative mb-5 overflow-x-auto rounded-xl border border-line bg-surface">
      <ol className="flex min-w-max items-stretch">
        {steps.map((s, i) => {
          const here = s.kind === kind
          const Icon = s.done && !here ? Check : s.icon
          const ring = here ? 'bg-accent text-on-accent' : s.done ? 'bg-success-bg text-success' : 'bg-surface-3 text-muted'
          return (
            <Fragment key={s.key}>
              {i > 0 && <li aria-hidden className="flex items-center text-line"><ChevronRight size={18} className={steps[i - 1].done ? 'text-success' : 'text-muted/50'} /></li>}
              <li aria-current={here ? 'step' : undefined} className={`flex items-center gap-2.5 px-3 py-2.5 ${here ? 'bg-accent-bg' : ''}`}>
                <span className={`grid size-7 shrink-0 place-items-center rounded-full ${ring}`}><Icon size={14} aria-hidden /></span>
                <span className="min-w-0 leading-tight">
                  <span className={`block text-xs font-semibold ${here ? 'text-accent' : s.done ? 'text-fg' : 'text-muted'}`}>
                    {s.label}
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
  if (step.key === 'paye') return <span className="block text-xs text-muted">{step.done ? t('flow.paidYes') : '—'}</span>
  if (step.docs.length === 0) return <span className="block text-xs text-muted">—</span>
  const shown = step.docs.slice(0, 2)
  return (
    <span className="num block text-xs">
      {shown.map((d, i) => (
        <Fragment key={d.id}>
          {i > 0 && ', '}
          {here && d.id === id
            ? <span className="font-semibold text-accent">{d.numero}</span>
            : <Link to={PATH[step.kind!] + d.id} className={`hover:underline ${CANCELLED.has(String(d.statut ?? '')) ? 'text-muted line-through' : 'text-accent'}`}>{d.numero}</Link>}
        </Fragment>
      ))}
      {step.docs.length > 2 && <span className="text-muted"> +{step.docs.length - 2}</span>}
    </span>
  )
}
