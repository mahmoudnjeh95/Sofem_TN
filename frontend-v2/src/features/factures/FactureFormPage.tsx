import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useT } from '../../i18n'
import { AutoInput, Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { SmartSelect, type Option } from '../../components/smart-select'
import { addDays, isoToday } from '../../lib/dates'
import { money } from '../../lib/format'
import { useClients, useSettingsFlat } from '../../lib/queries'
import { useBLsAFacturer, useCreateFromBLs, useEstimate } from './facturesApi'

export function FactureFormPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data: clients = [] } = useClients()
  const { data: settings } = useSettingsFlat()
  const all = useBLsAFacturer(null)
  const [clientId, setClientId] = useState<number | null>(null)
  const mine = useBLsAFacturer(clientId)
  const [selected, setSelected] = useState<number[]>([])
  const [dateFacture, setDateFacture] = useState(isoToday())
  const [dueOverride, setDueOverride] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const create = useCreateFromBLs()

  const bls = clientId == null ? [] : (mine.data?.bls ?? []).filter((b) => b.client_id === clientId)
  useEffect(() => { setSelected(bls.map((b) => b.id)) }, [clientId, mine.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const est = useEstimate(selected)

  const delay = useMemo(() => {
    const c = clients.find((x) => x.id === clientId)
    const fallback = Number(settings?.delai_paiement_jours)
    return c?.delai_paiement_jours ?? (Number.isFinite(fallback) ? fallback : 30)
  }, [clients, clientId, settings])
  const due = dueOverride ?? addDays(dateFacture, delay)
  const clientOptions = useMemo<Option[]>(() => (all.data?.clients ?? []).map((c) => ({ value: c.client_id, label: c.client_nom, hint: `${c.nb_bl} BL` })), [all.data])
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  async function save() {
    setError('')
    if (clientId == null) return setError(t('invoices.needCustomer'))
    if (selected.length === 0) return setError(t('invoices.needBl'))
    if (due < dateFacture) return setError(t('invoices.dueBeforeDate'))
    try {
      const r = await create.mutateAsync({ bl_ids: selected, date_facture: dateFacture, date_echeance: due, notes: notes.trim() || null })
      navigate(`/sales/invoices/${r.id}`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div>
      <PageHeader title={t('invoices.new')} />
      <div className="mx-auto max-w-5xl space-y-6">
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('invoices.pickCustomer')} htmlFor="f-client" className="sm:col-span-3">
              <SmartSelect id="f-client" options={clientOptions} value={clientId} clearable onChange={(v) => { setClientId(v === null ? null : Number(v)); setDueOverride(null) }} />
            </Field>
            <Field label={t('invoices.date')} htmlFor="f-date"><input id="f-date" type="date" value={dateFacture} onChange={(e) => setDateFacture(e.target.value)} className={inputCls} /></Field>
            <Field label={t('invoices.due')} htmlFor="f-due">
              <AutoInput id="f-due" type="date" value={due} auto={dueOverride === null && clientId !== null} title={t('invoices.dueAuto')} onChange={(e) => setDueOverride(e.target.value)} />
            </Field>
          </div>
        </section>

        {clientId !== null && (
          <section aria-label={t('invoices.toInvoice')} className="rounded-xl border border-line bg-surface p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold">{t('invoices.toInvoice')}</h2>
              {bls.length > 0 && <button type="button" onClick={() => setSelected(selected.length === bls.length ? [] : bls.map((b) => b.id))} className="text-sm text-accent hover:underline">{t('invoices.selectAll')}</button>}
            </div>
            {bls.length === 0 ? (
              <p className="text-muted">{t('invoices.noBl')}</p>
            ) : (
              <ul className="divide-y divide-line">
                {bls.map((b) => (
                  <li key={b.id}>
                    <label className="flex cursor-pointer flex-wrap items-center gap-4 py-2.5">
                      <input type="checkbox" checked={selected.includes(b.id)} onChange={() => toggle(b.id)} />
                      <span className="num font-medium">{b.numero}</span>
                      <span className="text-muted">{b.date_livraison}</span>
                      {b.commande_numero && <span className="num text-muted">{b.commande_numero}</span>}
                      <span className="num ml-auto">{fmt(b.montant_ttc)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {est.data && selected.length > 0 && (
          <section aria-label={t('invoices.estimate')} className="rounded-xl border border-line bg-surface p-5">
            <h2 className="mb-2 text-base font-semibold">{t('invoices.estimate')}</h2>
            <dl className="ml-auto w-full max-w-xs space-y-1">
              <div className="flex justify-between"><dt className="text-muted">{t('invoices.subtotal')}</dt><dd className="num">{fmt(est.data.totaux.montant_ht)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{t('invoices.fodec')}</dt><dd className="num">{fmt(est.data.totaux.montant_fodec)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{t('invoices.vat')}</dt><dd className="num">{fmt(est.data.totaux.montant_tva)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{t('invoices.stamp')}</dt><dd className="num">{fmt(est.data.totaux.timbre)}</dd></div>
              <div className="flex justify-between border-t border-line pt-1 text-lg font-semibold"><dt>{t('invoices.total')}</dt><dd data-testid="estimate-ttc" className="num">{fmt(est.data.totaux.montant_ttc)}</dd></div>
            </dl>
          </section>
        )}

        <section className="rounded-xl border border-line bg-surface p-5">
          <Field label={t('invoices.notes')} htmlFor="f-notes"><textarea id="f-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field>
        </section>
        {error && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{error}</p>}
      </div>

      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 mt-6 flex justify-end border-t border-line bg-surface px-6 py-3">
        <button type="button" onClick={save} disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{create.isPending ? t('common.saving') : t('invoices.create')}</button>
      </div>
    </div>
  )
}
