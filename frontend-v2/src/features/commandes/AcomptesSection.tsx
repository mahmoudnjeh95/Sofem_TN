import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { HandCoins } from 'lucide-react'
import { useT } from '../../i18n'
import { api } from '../../lib/api'
import { fmtDate, money } from '../../lib/format'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { DateInput } from '../../components/DateInput'
import { StatusBadge } from '../../components/StatusBadge'

export type Acompte = {
  id: number; numero: string; date_facture: string; statut: string; montant_ht: number; montant_tva: number
  montant_ttc: number; montant_paye: number; commande_numero?: string | null; deduit_sur?: string | null
  /** Part cancelled by credit notes: no longer deductible, no longer invoiced. */
  montant_avoir_ht?: number
}

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent'

/** What a down payment is still worth once its credit notes are taken off. */
const left = (r: Acompte) => Math.max(0, Math.round((Number(r.montant_ht || 0) - Number(r.montant_avoir_ht || 0)) * 1000) / 1000)

/** Down-payment invoices of a customer order: list, and a new one (amount HT or % of the order HT). */
export function AcomptesSection({ commandeId, montantHt, disabled }: { commandeId: number; montantHt: number; disabled?: boolean }) {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const fmt = (n: number | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const { data: rows = [] } = useQuery({
    queryKey: ['acomptes', commandeId],
    queryFn: () => api<Acompte[]>('/api/factures/acomptes', { params: { commande_id: commandeId } }),
  })
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'pct' | 'ht'>('pct')
  const [value, setValue] = useState('30')
  const [dateF, setDateF] = useState('')
  const [dateE, setDateE] = useState('')
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState('')
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<{ id: number }>('/api/factures/acompte', { body }),
    onSuccess: async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['acomptes'] }), qc.invalidateQueries({ queryKey: ['factures'] })]) },
  })

  const live = rows.filter((r) => r.statut !== 'ANNULEE')
  const done = live.reduce((s, r) => s + left(r), 0)
  const n = Number(value.replace(',', '.'))
  const ht = mode === 'pct' ? (montantHt * n) / 100 : n

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    if (!Number.isFinite(n) || n <= 0 || (mode === 'pct' && n > 100)) return setErr(t('acompte.invalid'))
    try {
      const r = await create.mutateAsync({
        commande_id: commandeId, ...(mode === 'pct' ? { pourcentage: n } : { montant_ht: n }),
        date_facture: dateF || undefined, date_echeance: dateE || undefined, notes: notes.trim() || undefined,
      })
      setOpen(false)
      navigate(`/sales/invoices/${r.id}`)
    } catch (x) {
      setErr((x as Error).message)
    }
  }

  return (
    <section aria-label={t('acompte.title')} className="mt-4 rounded-xl border border-line bg-surface p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{t('acompte.title')}</h2>
        {!disabled && <button type="button" className={btn} onClick={() => { setErr(''); setOpen(true) }}><HandCoins size={16} aria-hidden />{t('acompte.new')}</button>}
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted">{t('acompte.none')}</p> : (
        <>
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link to={`/sales/invoices/${r.id}`} className="num font-medium text-accent hover:underline">{r.numero}</Link>
                <span className="text-muted">{fmtDate(r.date_facture)}</span>
                <StatusBadge kind="facture" value={r.statut} />
                <span className="num">{fmt(r.montant_ht)} HT · {fmt(r.montant_ttc)} TTC</span>
                <span className="text-sm text-muted">{r.deduit_sur ? t('acompte.deductedOn', { numero: r.deduit_sur }) : r.statut === 'BROUILLON' ? t('acompte.draftHint') : r.statut === 'ANNULEE' ? '' : left(r) <= 0 ? t('acompte.credited') : Number(r.montant_avoir_ht) > 0 ? t('acompte.toDeductLeft', { left: fmt(left(r)) }) : t('acompte.toDeduct')}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted">{t('acompte.summary', { done: fmt(done), total: fmt(montantHt) })}</p>
        </>
      )}

      <Drawer open={open} onOpenChange={setOpen} title={t('acompte.new')}
        footer={<div className="flex justify-end gap-2">
          <button type="button" className={btn} onClick={() => setOpen(false)}>{t('common.cancel')}</button>
          <button type="submit" form="acompte-form" disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('acompte.create')}</button>
        </div>}>
        <form id="acompte-form" onSubmit={submit} className="space-y-4" noValidate>
          {err && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
          <p className="text-sm text-muted">{t('acompte.help')}</p>
          <div role="radiogroup" aria-label={t('acompte.mode')} className="flex gap-4">
            <label className="flex items-center gap-2"><input type="radio" name="acompte-mode" checked={mode === 'pct'} onChange={() => { setMode('pct'); setValue('30') }} className="accent-accent" />{t('acompte.byPct')}</label>
            <label className="flex items-center gap-2"><input type="radio" name="acompte-mode" checked={mode === 'ht'} onChange={() => { setMode('ht'); setValue('') }} className="accent-accent" />{t('acompte.byAmount')}</label>
          </div>
          <Field label={mode === 'pct' ? t('acompte.pct') : t('acompte.amount')} htmlFor="acompte-value">
            <input id="acompte-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputCls} num`} />
            {Number.isFinite(ht) && ht > 0 && <p className="mt-1 text-xs text-muted">{t('acompte.equals', { ht: fmt(ht), total: fmt(montantHt) })}</p>}
          </Field>
          <Field label={t('acompte.date')} htmlFor="acompte-date">
            <DateInput id="acompte-date" value={dateF} onChange={(e) => setDateF(e.target.value)} className={inputCls} />
          </Field>
          <Field label={t('acompte.dueDate')} htmlFor="acompte-due">
            <DateInput id="acompte-due" value={dateE} onChange={(e) => setDateE(e.target.value)} className={inputCls} />
            <p className="mt-1 text-xs text-muted">{t('acompte.dueHint')}</p>
          </Field>
          <Field label={t('quotes.notes')} htmlFor="acompte-notes">
            <textarea id="acompte-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
          </Field>
        </form>
      </Drawer>
    </section>
  )
}
