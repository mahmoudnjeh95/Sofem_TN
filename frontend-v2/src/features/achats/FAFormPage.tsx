import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useT } from '../../i18n'
import { AutoInput, Field, inputCls } from '../../components/Field'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { PageHeader } from '../../components/PageHeader'
import { SmartSelect, type Option } from '../../components/smart-select'
import { addDays, isoToday } from '../../lib/dates'
import { money, fmtDate } from '../../lib/format'
import { useFournisseurs, useSettingsFlat } from '../../lib/queries'
import { computeTotals } from '../../lib/totals'
import { useBRsAFacturer, useCreateFAFromBRs } from './achatsApi'
import { DateInput } from '../../components/DateInput'
import { DraftBanner } from '../../components/DraftBanner'
import { useDraft } from '../../lib/useDraft'
import { api } from '../../lib/api'
import { SCAN_ACCEPT, scanBody } from '../../lib/scan'
import { useOnChange } from '../../lib/useOnChange'

export function FAFormPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data: fournisseurs = [] } = useFournisseurs()
  const { data: settings } = useSettingsFlat()
  const open = useBRsAFacturer()
  const create = useCreateFAFromBRs()
  // "Invoice this receipt" arrives with the supplier chosen.
  const [params] = useSearchParams()
  const [supplierId, setSupplierId] = useState<number | null>(() => Number(params.get('supplier')) || null)
  const [selected, setSelected] = useState<number[]>([])
  const [numeroF, setNumeroF] = useState('')
  const [date, setDate] = useState(isoToday())
  const [dueOverride, setDueOverride] = useState<string | null>(null)
  const [tvaOverride, setTvaOverride] = useState<string | null>(null)
  const [paper, setPaper] = useState('')
  const [paperHt, setPaperHt] = useState('')
  const [paperTva, setPaperTva] = useState('')
  const [notes, setNotes] = useState('')
  const [scan, setScan] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  // Only what the user typed or chose (the BR selection is derived from the supplier).
  const draft = useDraft({ supplierId, numeroF, date, dueOverride, tvaOverride, paper, paperHt, paperTva, notes }, { key: 'purchase-invoice:new', message: t('draft.leaveAsk') })

  const all = useMemo(() => open.data?.brs ?? [], [open.data])
  const brs = useMemo(() => all.filter((b) => b.fournisseur_id === supplierId), [all, supplierId])
  useOnChange([supplierId, open.data], () => setSelected(brs.map((b) => b.id)))
  const supplier = fournisseurs.find((f) => f.id === supplierId)
  const options = useMemo<Option[]>(() => {
    const m = new Map<number, { name: string; n: number }>()
    for (const b of all) if (b.fournisseur_id != null) m.set(b.fournisseur_id, { name: b.fournisseur_nom ?? `#${b.fournisseur_id}`, n: (m.get(b.fournisseur_id)?.n ?? 0) + 1 })
    return [...m.entries()].map(([id, v]) => ({ value: id, label: v.name, hint: `${v.n} BR` }))
  }, [all])

  const delay = supplier?.delai_paiement_jours ?? (Number.isFinite(Number(settings?.delai_paiement_jours)) ? Number(settings?.delai_paiement_jours) : 30)
  const due = dueOverride ?? addDays(date, delay)
  const defaultTva = supplier?.tva_defaut ?? (Number.isFinite(Number(settings?.tva_rate)) ? Number(settings?.tva_rate) : 19)
  const tvaText = tvaOverride ?? String(defaultTva)
  const tva = parseNumber(tvaText) ?? defaultTva
  const timbre = Number.isFinite(Number(settings?.timbre_montant)) ? Number(settings?.timbre_montant) : 1
  const ht = brs.filter((b) => selected.includes(b.id)).reduce((s, b) => s + Number(b.montant_ht), 0)
  const calc = computeTotals(ht, { tva, fodec: 0, timbre })
  // The supplier's printed HT / VAT, when entered, replace ours (rounding differences).
  const hint = (n: number) => n.toFixed(3).replace('.', i18n.language === 'en' ? '.' : ',')
  const paperHtNum = parseNumber(paperHt)
  const paperTvaNum = parseNumber(paperTva)
  const estHt = paperHtNum ?? calc.ht
  const estTva = paperTvaNum ?? calc.tva
  const est = { ...calc, ht: estHt, tva: estTva, ttc: Math.round((estHt + estTva + calc.timbre) * 1000) / 1000 }
  const paperNum = parseNumber(paper)
  const gap = paperNum === undefined ? null : Math.round((paperNum - est.ttc) * 1000) / 1000
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  // Same tolerance as the server: the paper figures may only absorb rounding (1 TND or 0,5 %).
  const tooFar = (paperV: number | undefined, ours: number) => paperV !== undefined && Math.abs(paperV - ours) > Math.max(1, Math.abs(ours) * 0.005) + 0.0005
  const farField = tooFar(paperHtNum, calc.ht) ? 'ht' : tooFar(paperTvaNum, calc.tva) ? 'tva' : null
  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const orphans = all.filter((b) => b.fournisseur_id == null).length
  const litiges = (open.data?.litiges ?? []).filter((l) => l.fournisseur_id === supplierId)

  async function save() {
    setError(''); setInfo('')
    if (supplierId == null) return setError(t('pinv.needSupplier'))
    if (selected.length === 0) return setError(t('pinv.needBr'))
    if (due < date) return setError(t('pinv.dueBeforeDate'))
    try {
      const r = await create.mutateAsync({ br_ids: [...selected].sort((a, b) => a - b), ...(numeroF.trim() ? { numero_fournisseur: numeroF.trim() } : {}), date_facture: date, date_echeance: due, ...(paperNum !== undefined ? { montant_papier: paperNum } : {}), ...(paperHtNum !== undefined ? { ht_papier: paperHtNum } : {}), ...(paperTvaNum !== undefined ? { tva_papier: paperTvaNum } : {}), taux_tva: tva, notes: notes.trim() || null })
      draft.clear()
      if (r.ecart_papier) setInfo(t('pinv.createdGap', { amount: r.ecart_papier }))
      // The invoice is booked whatever happens to its scan: a refusal is told on the invoice's page, where it can be sent again.
      let scanError: string | undefined
      if (scan) try { await api(`/api/achats/fa/${r.id}/files`, { method: 'POST', body: await scanBody(scan) }) } catch (e) { scanError = (e as Error).message }
      navigate(`/purchasing/invoices/${r.id}`, { state: { scanError } })
    } catch (e) { setError((e as Error).message) }
  }

  return (
    <div>
      <PageHeader back={{ to: '/purchasing/invoices', label: t('nav.i.purchaseInvoices') }} title={t('pinv.new')} />
      <div className="max-w-6xl space-y-6">
        <DraftBanner draft={draft} onRestore={(s) => { setSupplierId(s.supplierId); setNumeroF(s.numeroF); setDate(s.date); setDueOverride(s.dueOverride); setTvaOverride(s.tvaOverride); setPaper(s.paper); setPaperHt(s.paperHt); setPaperTva(s.paperTva); setNotes(s.notes) }} />
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('pinv.pickSupplier')} htmlFor="fa-sup" className="sm:col-span-3"><SmartSelect id="fa-sup" options={options} value={supplierId} loading={open.isLoading} clearable onChange={(v) => { setSupplierId(v === null ? null : Number(v)); setDueOverride(null); setTvaOverride(null) }} />{orphans > 0 && <p className="mt-2 text-sm text-warning">{t('pinv.noSupplierBr', { n: orphans })}</p>}</Field>
            <Field label={t('pinv.supplierNumber')} htmlFor="fa-nf"><input id="fa-nf" value={numeroF} onChange={(e) => setNumeroF(e.target.value)} className={inputCls} /></Field>
            <Field label={t('pinv.date')} htmlFor="fa-date"><DateInput id="fa-date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
            <Field label={t('pinv.due')} htmlFor="fa-due"><AutoInput id="fa-due" type="date" value={due} auto={dueOverride === null && supplierId !== null} onChange={(e) => setDueOverride(e.target.value)} /></Field>
            <Field label={t('pinv.vatDefault')} htmlFor="fa-tva"><AutoInput id="fa-tva" inputMode="decimal" value={tvaText} auto={tvaOverride === null && supplier?.tva_defaut != null} onChange={(e) => setTvaOverride(e.target.value)} className="num" /></Field>
            <Field label={t('pinv.paperAmount')} htmlFor="fa-paper"><input id="fa-paper" inputMode="decimal" value={paper} onChange={(e) => setPaper(e.target.value)} className={`${inputCls} num`} /></Field>
            <Field label={t('pinv.paperHt')} htmlFor="fa-paper-ht"><input id="fa-paper-ht" inputMode="decimal" value={paperHt} onChange={(e) => setPaperHt(e.target.value)} placeholder={hint(calc.ht)} className={`${inputCls} num`} /></Field>
            <Field label={t('pinv.paperTva')} htmlFor="fa-paper-tva"><input id="fa-paper-tva" inputMode="decimal" value={paperTva} onChange={(e) => setPaperTva(e.target.value)} placeholder={hint(calc.tva)} className={`${inputCls} num`} /><p className="mt-1 text-xs text-muted">{t('pinv.paperHint')}</p></Field>
          </div>
        </section>
        {supplierId !== null && (
          <section aria-label={t('pinv.toInvoice')} className="rounded-xl border border-line bg-surface p-5">
            <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold">{t('pinv.toInvoice')}</h2>{brs.length > 0 && <button type="button" className="text-sm text-accent hover:underline" onClick={() => setSelected(selected.length === brs.length ? [] : brs.map((b) => b.id))}>{t('pinv.selectAll')}</button>}</div>
            {brs.length === 0 ? <p className="text-muted">{t('pinv.noBr')}</p> : (
              <ul className="divide-y divide-line">{brs.map((b) => (
                <li key={b.id}><label className="flex cursor-pointer flex-wrap items-center gap-4 py-2.5"><input type="checkbox" checked={selected.includes(b.id)} onChange={() => toggle(b.id)} /><span className="num font-medium">{b.numero}</span><span className="text-muted">{fmtDate(b.date_reception)}</span><span className="num text-muted">{b.bc_numero}</span><span className="num ms-auto">{fmt(Number(b.montant_ht))}</span></label></li>
              ))}</ul>
            )}
            {litiges.length > 0 && <p className="mt-3 text-sm text-warning">{t('pinv.disputed', { list: litiges.map((l) => l.numero).join(', ') })}</p>}
          </section>
        )}
        {supplierId !== null && selected.length > 0 && (
          <section aria-label={t('pinv.estimate')} className="rounded-xl border border-line bg-surface p-5">
            <h2 className="mb-2 text-base font-semibold">{t('pinv.estimate')}</h2>
            <dl className="ms-auto w-full max-w-xs space-y-1">
              <div className="flex justify-between"><dt className="text-muted">{t('pinv.ht')}</dt><dd className="num">{fmt(est.ht)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{t('pinv.vat')}</dt><dd className="num">{fmt(est.tva)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{t('pinv.stamp')}</dt><dd className="num">{fmt(est.timbre)}</dd></div>
              <div className="flex justify-between border-t border-line pt-1 text-lg font-semibold"><dt>{t('pinv.ttc')}</dt><dd data-testid="estimate-ttc" className="num">{fmt(est.ttc)}</dd></div>
            </dl>
            {farField && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{t('pinv.tooFar', { field: t(farField === 'ht' ? 'pinv.paperHt' : 'pinv.paperTva'), amount: fmt(farField === 'ht' ? calc.ht : calc.tva) })}</p>}
            {!farField && gap !== null && (Math.abs(gap) > 0.0005 ? <p className="mt-3 rounded-md bg-warning-bg px-3 py-2 text-warning">{t('pinv.gap', { amount: fmt(gap) })}</p> : <p className="mt-3 text-success">{t('pinv.gapNone')}</p>)}
          </section>
        )}
        <section className="rounded-xl border border-line bg-surface p-5"><Field label={t('pinv.files')} htmlFor="fa-scan" className="mb-4"><input id="fa-scan" type="file" accept={SCAN_ACCEPT} onChange={(e) => setScan(e.target.files?.[0] ?? null)} className="block w-full text-sm" /></Field><Field label={t('pinv.notes')} htmlFor="fa-notes"><textarea id="fa-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></Field></section>
        {info && <p role="status" className="rounded-md bg-warning-bg px-4 py-3 text-warning">{info}</p>}
        {error && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{error}</p>}
      </div>
      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 mt-6 flex justify-end border-t border-line bg-surface px-6 py-3">
        <button type="button" onClick={save} disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{create.isPending ? t('common.saving') : t('pinv.create')}</button>
      </div>
    </div>
  )
}
