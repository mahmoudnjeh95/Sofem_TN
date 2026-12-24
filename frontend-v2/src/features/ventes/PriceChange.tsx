import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { useT } from '../../i18n'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Field, inputCls } from '../../components/Field'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { api, getSession } from '../../lib/api'
import { money } from '../../lib/format'

/** What the price is attached to; the server finds the order, work orders, delivery notes and draft invoices behind it. */
export type PriceSource = 'commande' | 'of' | 'bl' | 'facture'
type Doc = { type: 'COMMANDE' | 'OF' | 'BL' | 'FACTURE' | 'AVOIR'; id: number; numero: string; ancien_ttc?: number; nouveau_ttc?: number; ancien_ht?: number; nouveau_ht?: number }
export type PriceResult = { mode: 'DIRECT' | 'COMPLEMENT' | 'AVOIR'; ancien_prix: number; nouveau_prix: number; documents: Doc[]; factures_conservees: string[] }

const DOC_LABEL = { COMMANDE: 'doc.order', OF: 'doc.workOrder', BL: 'doc.delivery', FACTURE: 'doc.invoice', AVOIR: 'doc.creditNote' } as const
/** Like the server: ADMIN and MANAGER only. */
const canChangePrice = () => ['ADMIN', 'MANAGER'].includes((getSession()?.role ?? '').toUpperCase())

/** Pencil next to a unit price. Shows nothing to the roles that may not change it. */
export function PriceChange({ source, lineId, label, price, onDone }: { source: PriceSource; lineId: number | undefined; label: string; price: number; onDone: (r: PriceResult, text: string) => void }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  if (!lineId || !canChangePrice()) return null
  return (
    <>
      <button type="button" aria-label={t('price.changeFor', { name: label })} title={t('price.change')} onClick={() => setOpen(true)} className="ms-1 inline-flex rounded p-1 align-middle text-muted hover:text-accent"><Pencil size={14} aria-hidden /></button>
      {open && <PriceDialog source={source} lineId={lineId} label={label} price={price} onClose={() => setOpen(false)} onDone={(r, text) => { setOpen(false); onDone(r, text) }} />}
    </>
  )
}

function PriceDialog({ source, lineId, label, price, onClose, onDone }: { source: PriceSource; lineId: number; label: string; price: number; onClose: () => void; onDone: (r: PriceResult, text: string) => void }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const fmt = (n: number | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const [text, setText] = useState('')
  const [reason, setReason] = useState('')
  const typed = parseNumber(text)
  const [asked, setAsked] = useState<number | undefined>()
  useEffect(() => { const h = setTimeout(() => setAsked(typed), 350); return () => clearTimeout(h) }, [typed])
  const url = `/api/prix-vente/${source}/${lineId}`
  // The server runs the change and rolls it back: what is shown is what will happen.
  const preview = useQuery({
    queryKey: ['prix-vente', source, lineId, asked], enabled: asked !== undefined && asked > 0, retry: false, gcTime: 0, staleTime: 0,
    queryFn: () => api<PriceResult>(`${url}/apercu`, { method: 'POST', body: { prix_unitaire_ht: asked } }),
  })
  const p = asked === typed && !preview.isFetching && !preview.isError ? preview.data : undefined
  const save = useMutation({
    mutationFn: () => api<PriceResult>(url, { method: 'POST', body: { prix_unitaire_ht: typed, motif: reason.trim(), ancien_prix: p?.ancien_prix } }),
    onSuccess: (r) => { void qc.invalidateQueries({ predicate: (x) => x.queryKey[0] !== 'prix-vente' }); onDone(r, t(`price.done.${r.mode}`, { numero: r.documents[0]?.numero ?? '', price: fmt(r.nouveau_prix) })) },
    onError: () => void preview.refetch(),
  })
  const err = save.error ?? (asked === typed ? preview.error : null)
  return (
    <ConfirmDialog open tone="primary" title={t('price.change')} message={t('price.current', { name: label, price: fmt(p?.ancien_prix ?? price) })} confirmLabel={t('price.confirm')}
      confirmDisabled={!p || reason.trim().length < 5 || save.isPending} onCancel={onClose} onConfirm={() => save.mutate()}>
      <div className="space-y-3">
        <Field required label={t('price.new')} htmlFor="price-new"><input id="price-new" inputMode="decimal" autoComplete="off" value={text} onChange={(e) => { save.reset(); setText(e.target.value) }} className={`${inputCls} num`} /></Field>
        <Field required label={t('price.reason')} hint={t('price.reasonHint')} htmlFor="price-reason"><input id="price-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
        {p && (
          <div role="status" data-testid="price-effect" className="rounded-md bg-accent-bg px-3 py-2 text-sm">
            <p className="font-medium">{t(`price.effect.${p.mode}`)}</p>
            <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
              {p.documents.map((d) => (
                <li key={`${d.type}-${d.id}`} className="flex flex-wrap justify-between gap-x-3">
                  <span>{t(DOC_LABEL[d.type])} {p.mode === 'DIRECT' && <span className="num">{d.numero}</span>}</span>
                  <span className="num">{d.nouveau_ttc !== undefined ? <>{d.ancien_ttc !== undefined && `${fmt(d.ancien_ttc)} → `}{fmt(d.nouveau_ttc)} {t('price.ttc')}</> : <>{fmt(d.ancien_ht)} → {fmt(d.nouveau_ht)} {t('price.ht')}</>}</span>
                </li>
              ))}
            </ul>
            {p.mode === 'DIRECT' && p.factures_conservees.length > 0 && <p className="mt-1">{t('price.kept', { numeros: p.factures_conservees.join(', ') })}</p>}
          </div>
        )}
        {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{(err as Error).message}</p>}
      </div>
    </ConfirmDialog>
  )
}
