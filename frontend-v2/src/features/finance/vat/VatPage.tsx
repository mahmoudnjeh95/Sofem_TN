import { Flash } from '../../../components/Flash'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileCheck2, FileCode2, Undo2 } from 'lucide-react'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { Stat, StatGrid, type StatTone } from '../../../components/Stat'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api, getSession, openDocument } from '../../../lib/api'
import { money, fmtDate } from '../../../lib/format'
import { TaxPayment, type TaxPaid } from './TaxPayment'
import { DateInput } from '../../../components/DateInput'

type Line = { numero?: string | null; date_facture?: string | null; tiers?: string | null; montant_ht: number; montant_tva: number; montant_ttc: number; source?: string }
type Depot = { periode: string; statut: string; date_depot: string; reference?: string | null; total_a_payer: number; credit_a_reporter: number; ecart_total: number; ecart_credit: number }
export type Decl = {
  periode: { year: number; month: number; start: string; end: string }
  ventes: { base_ht: number; tva: number; nb: number; nb_avoirs?: number }
  achats: { base_ht: number; tva: number; nb: number }
  tva_collectee: number; tva_deductible: number; tva_due: number; credit_reportable: number
  tva_deductible_biens_services?: number; tva_deductible_immobilisations?: number
  credit_anterieur?: number; credit_anterieur_source?: 'DECLARATION' | 'SAISI' | 'AUCUNE'; tva_retenue_source_subie?: number; tva_a_payer?: number
  ventes_par_taux?: { categorie: string; taux: number; base: number; tva: number }[]
  fodec?: number; droit_timbre?: { nb: number; montant: number }
  retenues_fournisseurs?: { nature: string; libelle: string; nb: number; base: number; montant: number }[]
  salaires?: { nb: number; brut: number; irpp: number; css: number; tfp: number; foprolos: number }
  salaires_valides_non_payes?: { nb: number; brut: number; irpp: number; css: number }
  tcl?: { base_ttc: number; taux: number; montant: number }
  lignes?: { code: string; libelle: string; montant: number }[]
  total_a_payer?: number
  receptions_non_facturees?: { nb: number; base_ht: number }
  detail_ventes: Line[]; detail_achats: Line[]
  depot?: Depot | null
  paiement?: TaxPaid | null
}
type Row = Line & { _id: number; nature: string }

const dateOnly = (s?: string | null) => (s ?? '').slice(0, 10)
const th = 'pb-2 font-medium'
const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-50'
const primary = 'inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50'

export function VatPage() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const lang = i18n.language?.startsWith('en') ? 'en' : 'fr'
  const role = getSession()?.role ?? ''
  const chief = ['ADMIN', 'MANAGER'].includes(role)
  // The return is made for a finished month: open on the previous one.
  const [now] = useState(() => new Date())
  const [last] = useState(() => new Date(now.getFullYear(), now.getMonth() - 1, 1))
  const [year, setYear] = useState(last.getFullYear())
  const [month, setMonth] = useState(last.getMonth() + 1)
  const [filing, setFiling] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [ref, setRef] = useState('')
  const [dateDepot, setDateDepot] = useState('')
  const [creditAnt, setCreditAnt] = useState('')
  const [motif, setMotif] = useState('')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const periode = `${year}-${String(month).padStart(2, '0')}`
  const { data: d, isLoading, error, refetch } = useQuery({ queryKey: ['vat', year, month], queryFn: () => api<Decl>('/api/tva/declaration', { params: { year, month } }) })
  const refresh = () => qc.invalidateQueries({ queryKey: ['vat'] })
  const file = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {}
      if (ref.trim()) body.reference = ref.trim()
      if (dateDepot) body.date_depot = dateDepot
      if (creditAnt.trim() !== '') body.credit_anterieur = Number(creditAnt.replace(',', '.'))
      return api(`/api/tva/declaration/${periode}/deposer`, { method: 'POST', body })
    },
    onSuccess: refresh,
  })
  const undo = useMutation({ mutationFn: () => api(`/api/tva/declaration/${periode}/annuler-depot`, { method: 'POST', body: { motif } }), onSuccess: refresh })

  const m = (n: number | undefined) => money(n ?? 0, 'TND', lang)
  const yearOpts = Array.from({ length: 6 }, (_, i) => ({ value: now.getFullYear() - i, label: String(now.getFullYear() - i) }))
  const monthOpts = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: t(`vat.m.${i + 1}`) }))
  const run = async (fn: () => Promise<unknown>, ok: string) => { setErr(''); setMsg(''); try { await fn(); setMsg(ok); return true } catch (x) { setErr((x as Error).message); return false } }

  const salesRows: Row[] = (d?.detail_ventes ?? []).map((l, i) => ({ ...l, _id: i, nature: l.montant_ttc < 0 ? 'AVOIR' : 'FACTURE' }))
  const purchaseRows: Row[] = (d?.detail_achats ?? []).map((l, i) => ({ ...l, _id: i, nature: l.source ?? 'FACTURE' }))
  const natureLabel = (v: string | number) => t(`status.vat.${v}`, { defaultValue: String(v) })
  const cols: Col<Row>[] = [
    { id: 'numero', header: t('vat.number'), accessor: (r) => r.numero ?? '', cell: (r) => <span className="num font-medium">{r.numero || '—'}</span> },
    { id: 'date', header: t('vat.date'), accessor: (r) => dateOnly(r.date_facture), cell: (r) => <span className="num">{fmtDate(r.date_facture)}</span> },
    { id: 'tiers', header: t('vat.party'), accessor: (r) => r.tiers ?? '' },
    { id: 'nature', header: t('vat.source'), accessor: (r) => r.nature, cell: (r) => <StatusBadge kind="vat" value={r.nature} /> },
    { id: 'ht', header: t('vat.base'), numeric: true, accessor: (r) => r.montant_ht, cell: (r) => <span className="num">{m(r.montant_ht)}</span> },
    { id: 'tva', header: t('vat.vat'), numeric: true, accessor: (r) => r.montant_tva, cell: (r) => <span className="num font-semibold">{m(r.montant_tva)}</span> },
    { id: 'ttc', header: t('vat.total'), numeric: true, accessor: (r) => r.montant_ttc, cell: (r) => <span className="num">{m(r.montant_ttc)}</span> },
  ]
  const facets = [{ id: 'nature', label: t('vat.filterSource'), accessor: (r: Row) => r.nature, format: natureLabel }]
  const card = (id: string, label: string, value: number | undefined, sub: string, tone?: StatTone) => (
    <Stat testId={id} label={label} value={value ?? 0} format={m} hint={sub || undefined} tone={tone} />
  )
  const credit = (d?.credit_reportable ?? 0) > 0
  const tvaRow = (label: string, v: number | undefined, sign = '', strong = false, testid?: string) => (
    <tr className={`border-t border-line ${strong ? 'font-semibold' : ''}`} data-testid={testid}><td className="py-1.5">{label}</td><td className="num py-1.5 text-end">{sign}{m(v)}</td></tr>
  )

  return (
    <div>
      <PageHeader title={t('vat.title')} subtitle={t('vat.subtitleMonthly')}
        actions={d && (
          <>
            <button type="button" className={btn} onClick={() => run(() => openDocument(`/api/tva/declaration/${periode}/export.csv`), '')}><Download size={16} aria-hidden />{t('vat.export')}</button>
            {(d.retenues_fournisseurs ?? []).length > 0
              ? <button type="button" className={btn} data-testid="vat-tej" onClick={() => run(() => openDocument(`/api/tva/declaration/${periode}/tej.xml`), '')}><FileCode2 size={16} aria-hidden />{t('vat.tej')}</button>
              : <button type="button" className={btn} data-testid="vat-tej" disabled title={t('vat.tejNone')}><FileCode2 size={16} aria-hidden />{t('vat.tej')}</button>}
            {chief && !d.depot && <button type="button" className={primary} onClick={() => { setFiling(true); setErr(''); setMsg('') }}><FileCheck2 size={16} aria-hidden />{t('vat.file')}</button>}
            {role === 'ADMIN' && d.depot && <button type="button" className={btn} onClick={() => { setUndoing(true); setErr(''); setMsg('') }}><Undo2 size={16} aria-hidden />{t('vat.unfile')}</button>}
          </>
        )} />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Field label={t('vat.year')} htmlFor="vat-year"><SmartSelect id="vat-year" options={yearOpts} value={year} onChange={(v) => v !== null && setYear(Number(v))} /></Field>
        <Field label={t('vat.month')} htmlFor="vat-month"><SmartSelect id="vat-month" options={monthOpts} value={month} onChange={(v) => v !== null && setMonth(Number(v))} /></Field>
        <div className="self-end pb-2 text-sm" data-testid="vat-status">
          {d?.depot
            ? <span className="rounded-md bg-success-bg px-2 py-1 text-success">{t('vat.filedOn', { date: fmtDate(d.depot.date_depot), ref: d.depot.reference || '—' })}</span>
            : d && <span className="rounded-md bg-warning-bg px-2 py-1 text-warning">{t('vat.notFiled', { date: `28/${String(month === 12 ? 1 : month + 1).padStart(2, '0')}/${month === 12 ? year + 1 : year}` })}</span>}
        </div>
      </div>
      <Flash text={msg} />
      {d?.depot && <div className="mb-5"><TaxPayment key={periode} code="DECLARATION" periode={periode} due={Number(d.depot.total_a_payer)} paid={d.paiement} /></div>}
      {err && <p role="alert" className="mb-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}

      {filing && d && (
        <section role="dialog" aria-label={t('vat.file')} className="mb-5 space-y-3 rounded-xl border border-accent bg-surface p-5">
          <p className="font-medium">{t('vat.fileAsk', { periode, total: m(d.total_a_payer) })}</p>
          <p className="text-sm text-muted">{t('vat.fileWarn')}</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('vat.receipt')} htmlFor="vat-ref"><input id="vat-ref" value={ref} onChange={(e) => setRef(e.target.value)} className={inputCls} /></Field>
            <Field label={t('vat.fileDate')} htmlFor="vat-date"><DateInput id="vat-date" value={dateDepot} onChange={(e) => setDateDepot(e.target.value)} className={inputCls} /></Field>
            {d.credit_anterieur_source !== 'DECLARATION' && (
              <Field label={t('vat.previousCredit')} htmlFor="vat-credit"><input id="vat-credit" inputMode="decimal" placeholder="0,000" value={creditAnt} onChange={(e) => setCreditAnt(e.target.value)} className={`${inputCls} num`} /></Field>
            )}
          </div>
          <div className="flex gap-3">
            <button type="button" className={primary} disabled={file.isPending} onClick={async () => { if (await run(() => file.mutateAsync(), t('vat.filed'))) setFiling(false) }}>{t('vat.fileConfirm')}</button>
            <button type="button" className={btn} onClick={() => setFiling(false)}>{t('common.cancel')}</button>
          </div>
        </section>
      )}
      {undoing && (
        <section role="dialog" aria-label={t('vat.unfile')} className="mb-5 space-y-3 rounded-xl border border-danger bg-surface p-5">
          <p>{t('vat.unfileAsk')}</p>
          <Field label={t('vat.reason')} htmlFor="vat-motif"><input id="vat-motif" value={motif} onChange={(e) => setMotif(e.target.value)} className={inputCls} /></Field>
          <div className="flex gap-3">
            <button type="button" className="rounded-md bg-danger px-3 py-2 font-semibold text-bg" disabled={undo.isPending} onClick={async () => { if (await run(() => undo.mutateAsync(), t('vat.unfiled'))) setUndoing(false) }}>{t('vat.unfileConfirm')}</button>
            <button type="button" className={btn} onClick={() => setUndoing(false)}>{t('common.cancel')}</button>
          </div>
        </section>
      )}

      {error ? <QueryError error={error} onRetry={() => refetch()} /> : !d ? <p className="text-muted">{t('common.loading')}</p> : (
        <div className="space-y-6">
          {d.depot && (Math.abs(d.depot.ecart_total) > 0.0005 || Math.abs(d.depot.ecart_credit) > 0.0005) && (
            <p role="alert" className="rounded-md bg-warning-bg px-4 py-3 text-warning">{t('vat.gap', { filed: m(d.depot.total_a_payer), live: m(d.total_a_payer) })}</p>
          )}
          <StatGrid cols={4}>
            {card('vat-collected', t('vat.collected'), d.tva_collectee, t('vat.salesBase', { base: m(d.ventes.base_ht), nb: d.ventes.nb }), 'info')}
            {card('vat-deductible', t('vat.deductible'), d.tva_deductible, t('vat.purchasesBase', { base: m(d.achats.base_ht), nb: d.achats.nb }), 'warning')}
            {card('vat-payable', credit ? t('vat.credit') : t('vat.payable'), credit ? d.credit_reportable : (d.tva_a_payer ?? d.tva_due), credit ? t('vat.creditNote') : '', credit ? 'success' : 'danger')}
            {card('vat-total', t('vat.totalDue'), d.total_a_payer ?? 0, t('vat.totalDueSub'))}
          </StatGrid>

          <div className="grid gap-6 lg:grid-cols-2">
            <section aria-label={t('vat.vatSection')} className="rounded-xl border border-line bg-surface p-5">
              <h2 className="mb-2 text-lg font-semibold">{t('vat.vatSection')}</h2>
              <table className="stack-phone mb-4 w-full text-start text-sm">
                <thead><tr className="text-muted"><th className={th}>{t('vat.category')}</th><th className={`${th} text-end`}>{t('vat.base')}</th><th className={`${th} text-end`}>{t('vat.vat')}</th></tr></thead>
                <tbody>
                  {(d.ventes_par_taux ?? []).map((r) => (
                    <tr key={`${r.categorie}-${r.taux}`} className="border-t border-line">
                      <td className="py-1.5">{r.categorie === 'TAXABLE' ? t('vat.rateRow', { taux: r.taux }) : t(`vat.cat.${r.categorie}`)}</td>
                      <td className="num py-1.5 text-end">{m(r.base)}</td><td className="num py-1.5 text-end">{m(r.tva)}</td>
                    </tr>
                  ))}
                  {(d.ventes_par_taux ?? []).length === 0 && <tr><td colSpan={3} className="py-2 text-muted">{t('vat.noSales')}</td></tr>}
                </tbody>
              </table>
              <table className="w-full text-start text-sm"><tbody>
                {tvaRow(t('vat.collected'), d.tva_collectee, '', true)}
                {tvaRow(t('vat.deductibleGoods'), d.tva_deductible_biens_services ?? d.tva_deductible, '− ')}
                {tvaRow(t('vat.deductibleAssets'), d.tva_deductible_immobilisations ?? 0, '− ')}
                {tvaRow(`${t('vat.previousCredit')} (${t(`vat.creditSrc.${d.credit_anterieur_source ?? 'AUCUNE'}`)})`, d.credit_anterieur ?? 0, '− ', false, 'vat-prev-credit')}
                {tvaRow(t('vat.withheldVat'), d.tva_retenue_source_subie ?? 0, '− ')}
                {credit ? tvaRow(t('vat.credit'), d.credit_reportable, '', true) : tvaRow(t('vat.payable'), d.tva_a_payer ?? d.tva_due, '', true)}
              </tbody></table>
            </section>

            <section aria-label={t('vat.recap')} className="rounded-xl border border-line bg-surface p-5">
              <h2 className="mb-2 text-lg font-semibold">{t('vat.recap')}</h2>
              <table className="w-full text-start text-sm" data-testid="vat-recap"><tbody>
                {(d.lignes ?? []).map((l) => <tr key={l.code} className="border-t border-line"><td className="py-1.5">{t(`vat.tax.${l.code}`, { defaultValue: l.libelle })}</td><td className="num py-1.5 text-end">{m(l.montant)}</td></tr>)}
                <tr className="border-t-2 border-line text-base font-semibold"><td className="py-2">{t('vat.totalDue')}</td><td className="num py-2 text-end">{m(d.total_a_payer)}</td></tr>
              </tbody></table>
              {(d.retenues_fournisseurs ?? []).length > 0 && (
                <>
                  <h3 className="mt-4 mb-1 text-sm font-semibold">{t('vat.withholdingByNature')}</h3>
                  <table className="w-full text-start text-sm"><tbody>
                    {d.retenues_fournisseurs!.map((r) => <tr key={r.nature} className="border-t border-line"><td className="py-1">{t(`suppliers.nature.${r.nature}`, { defaultValue: r.libelle })} ({r.nb})</td><td className="num py-1 text-end">{m(r.base)}</td><td className="num py-1 text-end">{m(r.montant)}</td></tr>)}
                  </tbody></table>
                </>
              )}
              {d.salaires && d.salaires.nb > 0 && <p className="mt-3 text-sm text-muted">{t('vat.payrollNote', { nb: d.salaires.nb, brut: m(d.salaires.brut) })}</p>}
              {d.salaires_valides_non_payes && d.salaires_valides_non_payes.nb > 0 && <p className="mt-1 text-sm text-muted">{t('vat.payrollUnpaid', { nb: d.salaires_valides_non_payes.nb, brut: m(d.salaires_valides_non_payes.brut) })}</p>}
            </section>
          </div>

          {(d.receptions_non_facturees?.nb ?? 0) > 0 && (
            <p className="rounded-md border border-line bg-surface px-4 py-3 text-sm" data-testid="vat-pending">{t('vat.notInvoiced', { nb: d.receptions_non_facturees!.nb, base: m(d.receptions_non_facturees!.base_ht) })}</p>
          )}
          <p className="text-sm text-muted">{t('vat.noteMonthly')}</p>
          <section data-testid="vat-sales">
            <h2 className="mb-2 text-lg font-semibold">{t('vat.salesDetail')}</h2>
            <DataTable id="vat-sales" rows={salesRows} columns={cols} getRowId={(r) => r._id} loading={isLoading} exportName={`tva-collectee-${periode}`} facets={facets} />
          </section>
          <section data-testid="vat-purchases">
            <h2 className="mb-2 text-lg font-semibold">{t('vat.purchasesDetail')}</h2>
            <DataTable id="vat-purchases" rows={purchaseRows} columns={cols} getRowId={(r) => r._id} loading={isLoading} exportName={`tva-deductible-${periode}`} facets={facets} />
          </section>
        </div>
      )}
    </div>
  )
}
