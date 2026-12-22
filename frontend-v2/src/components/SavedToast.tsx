import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, X } from 'lucide-react'
import { useT } from '../i18n'
import { onNotice, type Notice } from '../lib/saved'

/** Time the page has to add its own words before the message is shown. */
export const SETTLE_MS = 600
export const SHOW_MS = 5000

// What a record is called, from the start of its address (longest first).
const NOUNS: [string, string][] = [
  ['/api/achats/demandes-prix', 'rfq'], ['/api/achats/paiements', 'payment'], ['/api/achats/da', 'da'], ['/api/achats/bc', 'bc'], ['/api/achats/br', 'br'], ['/api/achats/fa', 'fa'],
  ['/api/qualite/controles', 'check'], ['/api/qualite/nc', 'nc'], ['/api/paie/employes', 'employee'], ['/api/auth/users', 'user'],
  ['/api/commandes-client', 'order'], ['/api/devis', 'quote'], ['/api/bl', 'delivery'], ['/api/factures', 'invoice'], ['/api/avoirs', 'creditNote'], ['/api/clients', 'client'],
  ['/api/fournisseurs', 'supplier'], ['/api/materiaux', 'material'], ['/api/produits', 'product'], ['/api/machines', 'machine'], ['/api/maintenance', 'maintenance'],
  ['/api/operateurs', 'operator'], ['/api/planning', 'slot'], ['/api/of', 'of'], ['/api/encaissements', 'receipt'], ['/api/charges', 'expense'], ['/api/settings', 'settings'],
]
// What was done, from the end of its address.
const VERBS: [RegExp, string][] = [
  [/\/(annuler[a-z-]*|cancel)$/, 'cancelled'], [/\/approve$/, 'approved'], [/\/reject$/, 'rejected'], [/\/convert$/, 'converted'],
  [/\/(email)$/, 'sent'], [/\/(valider|confirmer)$/, 'validated'], [/\/livrer$/, 'delivered'],
]

// A change of status says what it means.
const STATUS_VERBS: Record<string, string> = { APPROVED: 'approved', APPROUVE: 'approved', CANCELLED: 'cancelled', ANNULE: 'cancelled', ANNULEE: 'cancelled', REJECTED: 'rejected', REFUSE: 'rejected' }

type Shown = { error: boolean; text: string; link?: { to: string; label: string } }

/** One message at the bottom of the screen for every action: what was done, or why it failed. */
export function SavedToast() {
  const { t } = useT()
  const [shown, setShown] = useState<Shown | null>(null)

  useEffect(() => {
    let settle: ReturnType<typeof setTimeout> | undefined
    let hide: ReturnType<typeof setTimeout> | undefined
    let batch: Notice[] = []
    const describe = (n: Notice): Shown => {
      if (n.type === 'page') return { error: !!n.error, text: n.text, link: n.link }
      if (n.type === 'fail') return { error: true, text: `${t('toast.failed')} : ${n.message}` }
      const verb = n.method === 'DELETE' ? 'deleted' : STATUS_VERBS[n.statut ?? ''] ?? VERBS.find(([re]) => re.test(n.path))?.[1]
        ?? (n.method === 'PUT' || n.method === 'PATCH' ? 'updated' : n.status === 201 ? 'created' : 'saved')
      const noun = NOUNS.find(([p]) => n.path === p || n.path.startsWith(`${p}/`))?.[1]
      const subject = [noun ? t(`toast.n.${noun}`) : '', n.numero ?? ''].filter(Boolean).join(' ')
      return { error: false, text: subject ? `${subject} — ${t(`toast.${verb}`)}` : t(`toast.${verb}`) }
    }
    const show = () => {
      // The page's own words first, then a failure, then the plain success.
      const best = batch.findLast((n) => n.type === 'page' && n.error) ?? batch.findLast((n) => n.type === 'page')
        ?? batch.findLast((n) => n.type === 'fail') ?? batch[batch.length - 1]
      settle = undefined
      batch = []
      const next = describe(best)
      setShown(next)
      clearTimeout(hide)
      // A failure stays until it is closed or something else happens.
      if (!next.error) hide = setTimeout(() => setShown(null), SHOW_MS)
    }
    const off = onNotice((n) => {
      // Several writes in a row (a bulk action) give one message.
      if (settle) clearTimeout(settle)
      else { clearTimeout(hide); setShown(null) }
      batch.push(n)
      settle = setTimeout(show, SETTLE_MS)
    })
    return () => { off(); clearTimeout(settle); clearTimeout(hide) }
  }, [t])

  const Icon = shown?.error ? AlertTriangle : CheckCircle2
  return (
    <div data-toast className="pointer-events-none fixed inset-x-4 bottom-4 z-[90] flex justify-center">
      {shown && (
        <div role={shown.error ? 'alert' : 'status'} className={`anim-scale-in pointer-events-auto flex max-w-xl items-center gap-3 rounded-xl border px-4 py-3 font-medium shadow-2xl ${shown.error ? 'border-danger bg-danger-bg text-danger' : 'border-success bg-success-bg text-success'}`}>
          <Icon size={18} aria-hidden className="shrink-0" />
          <span>{shown.text} {shown.link && <Link to={shown.link.to} onClick={() => setShown(null)} className="font-semibold underline">{shown.link.label}</Link>}</span>
          <button type="button" aria-label={t('toast.close')} onClick={() => setShown(null)} className="shrink-0 rounded-md p-1 hover:bg-surface-3"><X size={16} aria-hidden /></button>
        </div>
      )}
    </div>
  )
}
