import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Eye } from 'lucide-react'
import { api } from '../../lib/api'
import { previewPdf } from '../../lib/pdfViewer'
import { useT } from '../../i18n'
import { AutoInput, Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { SmartSelect, type Option } from '../../components/smart-select'
import { addDays, isoToday } from '../../lib/dates'
import { money, fmtDate } from '../../lib/format'
import { useClients, useSettingsFlat } from '../../lib/queries'
import { useBLsAFacturer, useCreateFromBLs, useCreateFromOF, useEligibleOFs, useEstimate, type FromOFBody } from './facturesApi'
import { DateInput } from '../../components/DateInput'
import { DraftBanner } from '../../components/DraftBanner'
import { useDraft } from '../../lib/useDraft'
import { useOnChange } from '../../lib/useOnChange'

export function FactureFormPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data: clients = [] } = useClients()
  const { data: settings } = useSettingsFlat()
  const all = useBLsAFacturer(null)
  const onlyBl = Number(useSearchParams()[0].get('bl')) || null   // "Livrer et facturer": only that delivery note is ticked
  const fromBl = Number(useSearchParams()[0].get('client')) || null   // "Créer la facture" on a delivered BL
  const [clientId, setClientId] = useState<number | null>(fromBl)
  const mine = useBLsAFacturer(clientId)
  const [selected, setSelected] = useState<number[]>([])
  const [dateFacture, setDateFacture] = useState(isoToday())
  const [dueOverride, setDueOverride] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const create = useCreateFromBLs()
  const createOF = useCreateFromOF()
  const fromOf = Number(useSearchParams()[0].get('of')) || null   // a finished work order picked in "To invoice"
  const [source, setSource] = useState<'bl' | 'of'>(fromOf ? 'of' : 'bl')
  const [ofId, setOfId] = useState<number | null>(fromOf)
  const ofs = useEligibleOFs(source === 'of')
  const selectedOf = (ofs.data ?? []).find((o) => o.id === ofId)
  // An order without a frozen price cannot be invoiced as "stamp only": the unit price must be entered here (it is then frozen on the order).
  const ofDetail = useQuery({ queryKey: ['of', ofId], queryFn: () => api<{ produit_prix_snapshot?: number | null }>(`/api/of/${ofId}`), enabled: source === 'of' && ofId != null })
  const unpriced = source === 'of' && ofId != null && !!ofDetail.data && !(Number(ofDetail.data.produit_prix_snapshot) > 0)
  const [unitPrice, setUnitPrice] = useState('')
  const ofQty = Number(selectedOf?.quantite) || 1
  const typedPrice = Number(unitPrice.replace(',', '.'))
  const draft = useDraft({ source, clientId, ofId, dateFacture, dueOverride, notes, unitPrice }, { key: 'invoice:new', message: t('draft.leaveAsk') })
  const billPrice = unpriced ? (Number.isFinite(typedPrice) ? typedPrice : 0) : Number(ofDetail.data?.produit_prix_snapshot) || 0

  const bls = clientId == null ? [] : (mine.data?.bls ?? []).filter((b) => b.client_id === clientId)
  useOnChange([clientId, mine.data], () => setSelected(bls.filter((b) => onlyBl == null || b.id === onlyBl).map((b) => b.id)))
  // Down-payment invoices to deduct: null = those of the BLs' orders (what the server picks).
  const [acompteIds, setAcompteIds] = useState<number[] | null>(null)
  useOnChange([selected.join(',')], () => setAcompteIds(null))
  const est = useEstimate(selected, acompteIds)
  const acomptes = est.data?.acomptes ?? []
  const deduits = acomptes.filter((a) => a.deduit).map((a) => a.id)
  const toggleAcompte = (aid: number) => setAcompteIds(deduits.includes(aid) ? deduits.filter((x) => x !== aid) : [...deduits, aid])

  const delay = useMemo(() => {
    const c = clients.find((x) => x.id === (source === 'bl' ? clientId : selectedOf?.client_id))
    const fallback = Number(settings?.delai_paiement_jours)
    return c?.delai_paiement_jours ?? (Number.isFinite(fallback) ? fallback : 30)
  }, [clients, clientId, settings, source, selectedOf])
  const due = dueOverride ?? addDays(dateFacture, delay)
  const ofOptions = useMemo<Option[]>(() => (ofs.data ?? []).map((o) => ({ value: o.id, label: o.numero, hint: o.client_nom, group: o.client_nom, keywords: [o.client_nom ?? '', o.produit_nom ?? ''] })), [ofs.data])
  const clientOptions = useMemo<Option[]>(() => (all.data?.clients ?? []).map((c) => ({ value: c.client_id, label: c.client_nom, hint: `${c.nb_bl} BL` })), [all.data])
  const fmt = (n: number | null | undefined) => money(Number(n) || 0, 'TND', i18n.language)
  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  async function save() {
    setError('')
    if (source === 'of') {
      if (ofId == null) return setError(t('invoices.needOf'))
      if (due < dateFacture) return setError(t('invoices.dueBeforeDate'))
      const price = typedPrice
      if (unpriced && !(Number.isFinite(price) && price > 0)) return setError(t('invoices.unpricedNeedPrice'))
      try {
        const body: FromOFBody = { date_facture: dateFacture, date_echeance: due, notes: notes.trim() || null }
        if (unpriced) body.prix_unitaire_ht = price
        const r = await createOF.mutateAsync({ ofId, body })
        draft.clear()
        navigate(`/sales/invoices/${r.id}`)
      } catch (e) { setError((e as Error).message) }
      return
    }
    if (clientId == null) return setError(t('invoices.needCustomer'))
    if (selected.length === 0) return setError(t('invoices.needBl'))
    if (due < dateFacture) return setError(t('invoices.dueBeforeDate'))
    try {
      const r = await create.mutateAsync({ bl_ids: selected, date_facture: dateFacture, date_echeance: due, notes: notes.trim() || null, acompte_ids: acompteIds })
      draft.clear()
      navigate(`/sales/invoices/${r.id}`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const [previewing, setPreviewing] = useState(false)
  async function preview() {
    setError('')
    setPreviewing(true)
    try {
      if (source === 'of') {
        if (ofId == null) return setError(t('invoices.needOf'))
        if (due < dateFacture) return setError(t('invoices.dueBeforeDate'))
        const price = typedPrice
        if (unpriced && !(Number.isFinite(price) && price > 0)) return setError(t('invoices.unpricedNeedPrice'))
        const body: FromOFBody = { date_facture: dateFacture, date_echeance: due, notes: notes.trim() || null }
        if (unpriced) body.prix_unitaire_ht = price
        // Rendered by the server exactly as it will print (customer template, columns, language)
        await previewPdf(`/api/factures/preview-of/${ofId}/pdf`, { body, title: t('invoices.previewTitle'), draft: true })
      } else {
        if (clientId == null) return setError(t('invoices.needCustomer'))
        if (selected.length === 0) return setError(t('invoices.needBl'))
        if (due < dateFacture) return setError(t('invoices.dueBeforeDate'))
        await previewPdf('/api/factures/preview-bls/pdf', { body: { bl_ids: selected, date_facture: dateFacture, date_echeance: due, notes: notes.trim() || null, acompte_ids: acompteIds }, title: t('invoices.previewTitle'), draft: true })
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPreviewing(false)
    }
  }

  return (
    <div>
      <PageHeader back={{ to: '/sales/invoices', label: t('nav.i.invoices') }} title={t('invoices.new')} />
      <div className="max-w-6xl space-y-6">
        {onlyBl != null && bls.some((b) => b.id === onlyBl) && <p role="status" className="rounded-md bg-accent-bg px-4 py-3 text-sm text-accent">{t('invoices.fromBl', { numero: bls.find((b) => b.id === onlyBl)?.numero })}</p>}
        <DraftBanner draft={draft} onRestore={(s) => { setSource(s.source); setClientId(s.clientId); setOfId(s.ofId); setDateFacture(s.dateFacture); setDueOverride(s.dueOverride); setNotes(s.notes); setUnitPrice(s.unitPrice) }} />
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div role="group" className="flex gap-2 sm:col-span-3">
              {(['bl', 'of'] as const).map((k) => (
                <button key={k} type="button" aria-pressed={source === k} onClick={() => { setSource(k); setError(''); setDueOverride(null) }}
                  className={`rounded-md border px-3 py-1.5 text-sm font-medium ${source === k ? 'border-accent bg-accent-bg text-accent' : 'border-line text-muted hover:text-fg'}`}>{t(`invoices.source.${k}`)}</button>
              ))}
            </div>
            {source === 'bl' ? (
              <Field label={t('invoices.pickCustomer')} htmlFor="f-client" className="sm:col-span-3">
                <SmartSelect id="f-client" options={clientOptions} value={clientId} loading={all.isLoading} clearable onChange={(v) => { setClientId(v === null ? null : Number(v)); setDueOverride(null) }} />
              </Field>
            ) : (
              <div className="sm:col-span-3">
                <Field label={t('invoices.pickOf')} htmlFor="f-of">
                  <SmartSelect id="f-of" options={ofOptions} value={ofId} clearable onChange={(v) => { setOfId(v === null ? null : Number(v)); setDueOverride(null); setUnitPrice('') }} />
                </Field>
                {selectedOf && (
                  <dl data-testid="of-billing" className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border border-line p-3 sm:grid-cols-4">
                    <div className="col-span-2"><dt className="text-sm text-muted">{t('invoices.of.product')}</dt><dd className="font-medium">{selectedOf.produit_nom || '—'}</dd></div>
                    <div><dt className="text-sm text-muted">{t('invoices.of.qty')}</dt><dd data-testid="of-qty" className="num font-medium">{ofQty}</dd></div>
                    <div><dt className="text-sm text-muted">{t('invoices.of.unitPrice')}</dt><dd data-testid="of-unit-price" className="num font-medium">{billPrice > 0 ? fmt(billPrice) : '—'}</dd></div>
                    <div className="col-span-2 border-t border-line pt-2 sm:col-span-4 flex items-baseline justify-between"><dt className="text-muted">{t('invoices.of.totalHt', { qty: ofQty })}</dt><dd data-testid="of-total-ht" className="num text-lg font-semibold">{billPrice > 0 ? fmt(billPrice * ofQty) : '—'}</dd></div>
                  </dl>
                )}
                {unpriced && (
                  <div data-testid="of-unpriced" className="mt-3 space-y-2 rounded-md bg-warning-bg px-3 py-2 text-warning">
                    <p className="font-medium">{t('invoices.unpricedWarn')}</p>
                    <Link to={`/production/work-orders/${ofId}`} className="font-medium underline">{t('invoices.unpricedFix')}</Link>
                    <Field label={t('invoices.unpricedPrice')} htmlFor="f-of-price">
                      <input id="f-of-price" inputMode="decimal" required value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className={`${inputCls} num max-w-xs`} />
                    </Field>
                  </div>
                )}
                {ofs.data && ofs.data.length === 0 && <p className="mt-2 text-muted">{t('invoices.noOf')}</p>}
              </div>
            )}
            <Field label={t('invoices.date')} htmlFor="f-date"><DateInput id="f-date" value={dateFacture} onChange={(e) => setDateFacture(e.target.value)} className={inputCls} /></Field>
            <Field label={t('invoices.due')} htmlFor="f-due">
              <AutoInput id="f-due" type="date" value={due} auto={dueOverride === null && (source === 'bl' ? clientId !== null : selectedOf != null)} title={t('invoices.dueAuto')} onChange={(e) => setDueOverride(e.target.value)} />
            </Field>
          </div>
        </section>

        {source === 'bl' && clientId !== null && (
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
                      <span className="text-muted">{fmtDate(b.date_livraison)}</span>
                      {b.commande_numero && <span className="num text-muted">{b.commande_numero}</span>}
                      <span className="num ms-auto">{fmt(b.montant_ttc)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {source === 'bl' && est.data && selected.length > 0 && (
          <section aria-label={t('invoices.estimate')} className="rounded-xl border border-line bg-surface p-5">
            <h2 className="mb-2 text-base font-semibold">{t('invoices.estimate')}</h2>
            {acomptes.length > 0 && (
              <fieldset className="mb-4 rounded-md border border-line p-3">
                <legend className="px-1 text-sm font-medium">{t('invoices.acomptes')}</legend>
                <p className="mb-2 text-xs text-muted">{t('invoices.acomptesHelp')}</p>
                <ul className="space-y-1">
                  {acomptes.map((a) => (
                    <li key={a.id}>
                      <label className="flex flex-wrap items-center gap-2 text-sm">
                        <input type="checkbox" checked={a.deduit} onChange={() => toggleAcompte(a.id)} className="size-4 accent-accent" />
                        <span className="num font-medium">{a.numero}</span>
                        <span className="text-muted">{fmtDate(a.date_facture)}{a.commande_numero ? ` · ${a.commande_numero}` : ''}</span>
                        <span className="num">{fmt(a.montant_ht)} HT</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}
            <dl className="ms-auto w-full max-w-xs space-y-1">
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

      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 mt-6 flex justify-end gap-3 border-t border-line bg-surface px-6 py-3">
        <button type="button" onClick={preview} disabled={previewing} aria-label={previewing ? t('common.loading') : t('pdf.preview')} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-60 sm:px-4"><Eye size={16} aria-hidden /><span className="hidden sm:inline">{previewing ? t('common.loading') : t('pdf.preview')}</span></button>
        <button type="button" onClick={save} disabled={create.isPending || createOF.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{create.isPending ? t('common.saving') : t('invoices.create')}</button>
      </div>
    </div>
  )
}
