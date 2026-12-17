import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Receipt } from 'lucide-react'
import { useT } from '../../i18n'
import { api } from '../../lib/api'
import { money, fmtNum } from '../../lib/format'

type Ligne = { designation: string; quantite: number; prix_unitaire_ht: number; montant_ht: number; montant_ttc: number; of_id?: number | null; commande_ligne_id?: number | null; acompte_facture_id?: number | null }
export type OrderInvoicePreview = {
  lignes: Ligne[]
  en_production: string[]
  totaux: { montant_ht: number; montant_fodec: number; montant_tva: number; timbre: number; montant_ttc: number } | null
  acomptes: { id: number; numero: string; deduit?: boolean }[]
}

const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const primary = 'inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'

/** "Facturer la commande": one invoice (one stamp) for the finished work orders and the service lines not invoiced yet. */
export function InvoiceOrderPanel({ commandeId, onClose }: { commandeId: number; onClose: () => void }) {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [err, setErr] = useState('')
  const fmt = (n: number | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const { data, isLoading, error } = useQuery({
    queryKey: ['commande-a-facturer', commandeId],
    queryFn: () => api<OrderInvoicePreview>(`/api/factures/commande/${commandeId}/a-facturer`),
  })
  const create = useMutation({
    mutationFn: () => api<{ id: number }>(`/api/factures/from-commande/${commandeId}`, { method: 'POST', body: {} }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['commandes'] }); qc.invalidateQueries({ queryKey: ['factures'] })
      navigate(`/sales/invoices/${r.id}`)
    },
    onError: (e) => setErr((e as Error).message),
  })

  return (
    <section aria-label={t('orders.invoice.title')} className="mt-4 rounded-xl border border-accent bg-surface p-5">
      <h2 className="mb-1 text-base font-semibold">{t('orders.invoice.title')}</h2>
      <p className="mb-3 text-sm text-muted">{t('orders.invoice.hint')}</p>
      {isLoading && <p className="text-muted">{t('common.loading')}</p>}
      {error && <p role="alert" className="text-danger">{(error as Error).message}</p>}
      {data && data.lignes.length === 0 && <p role="status">{t('orders.invoice.nothing')}</p>}
      {data && data.lignes.length > 0 && data.totaux && (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-muted"><th className="pb-2 font-medium">{t('orders.invoice.line')}</th><th className="pb-2 text-right font-medium">{t('orders.invoice.qty')}</th><th className="pb-2 text-right font-medium">{t('orders.invoice.ht')}</th></tr></thead>
          <tbody>
            {data.lignes.map((l, i) => (
              <tr key={i} className="border-t border-line"><td className="py-1.5">{l.designation}</td><td className="num py-1.5 text-right">{fmtNum(l.quantite)}</td><td className="num py-1.5 text-right">{fmt(l.montant_ht)}</td></tr>
            ))}
          </tbody>
          <tfoot className="border-t border-line">
            <tr><td colSpan={2} className="pt-2 text-right text-muted">{t('orders.invoice.ht')}</td><td className="num pt-2 text-right">{fmt(data.totaux.montant_ht)}</td></tr>
            {data.totaux.montant_fodec > 0 && <tr><td colSpan={2} className="text-right text-muted">FODEC</td><td className="num text-right">{fmt(data.totaux.montant_fodec)}</td></tr>}
            <tr><td colSpan={2} className="text-right text-muted">{t('orders.invoice.vat')}</td><td className="num text-right">{fmt(data.totaux.montant_tva)}</td></tr>
            <tr><td colSpan={2} className="text-right text-muted">{t('orders.invoice.stamp')}</td><td className="num text-right">{fmt(data.totaux.timbre)}</td></tr>
            <tr className="font-semibold"><td colSpan={2} className="text-right">{t('orders.invoice.ttc')}</td><td className="num text-right">{fmt(data.totaux.montant_ttc)}</td></tr>
          </tfoot>
        </table>
      )}
      {data && data.en_production.length > 0 && <p role="status" className="mt-3 text-sm text-warning">{t('orders.invoice.waiting', { ofs: data.en_production.join(', ') })}</p>}
      {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        {data && data.lignes.length > 0 && <button type="button" className={primary} disabled={create.isPending} onClick={() => { setErr(''); create.mutate() }}><Receipt size={16} aria-hidden />{t('orders.invoice.confirm')}</button>}
        <button type="button" className={btn} onClick={onClose}>{t('common.close')}</button>
      </div>
    </section>
  )
}
