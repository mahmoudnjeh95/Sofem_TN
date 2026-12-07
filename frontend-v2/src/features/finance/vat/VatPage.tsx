import { useMemo, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Field } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { money, fmtDate } from '../../../lib/format'

type Line = { numero?: string | null; date_facture?: string | null; tiers?: string | null; montant_ht: number; montant_tva: number; montant_ttc: number; source?: string }
type Decl = {
  periode: { year: number; month: number; start: string; end: string }
  ventes: { base_ht: number; tva: number; nb: number }
  achats: { base_ht: number; tva: number; nb: number }
  tva_collectee: number; tva_deductible: number; tva_due: number; credit_reportable: number
  detail_ventes: Line[]; detail_achats: Line[]
}
type Row = Line & { _id: number; nature: string }
type Kind = 'month' | 'quarter'

const r3 = (n: number) => Math.round(n * 1000) / 1000
const sum = (ds: Decl[], f: (d: Decl) => number) => r3(ds.reduce((a, d) => a + (f(d) || 0), 0))
const dateOnly = (s?: string | null) => (s ?? '').slice(0, 10)

export function VatPage() {
  const { t, i18n } = useT()
  const lang = i18n.language?.startsWith('en') ? 'en' : 'fr'
  const [now] = useState(() => new Date())
  const [year, setYear] = useState(now.getFullYear())
  const [kind, setKind] = useState<Kind>('month')
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [quarter, setQuarter] = useState(Math.floor(now.getMonth() / 3) + 1)
  const months = kind === 'month' ? [month] : [1, 2, 3].map((i) => (quarter - 1) * 3 + i)
  const results = useQueries({
    queries: months.map((m) => ({ queryKey: ['vat', year, m], queryFn: () => api<Decl>('/api/tva/declaration', { params: { year, month: m } }) })),
  })
  const error = results.find((r) => r.error)?.error
  const loading = results.some((r) => r.isLoading)
  const ready = results.every((r) => r.data)
  const ds: Decl[] = useMemo(() => (ready ? results.map((r) => r.data as Decl) : []), [results, ready])

  const m = (n: number) => money(n, 'TND', lang)
  const yearOpts = Array.from({ length: 6 }, (_, i) => ({ value: now.getFullYear() - i, label: String(now.getFullYear() - i) }))
  const kindOpts = [{ value: 'month', label: t('vat.type.month') }, { value: 'quarter', label: t('vat.type.quarter') }]
  const monthOpts = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: t(`vat.m.${i + 1}`) }))
  const quarterOpts = [1, 2, 3, 4].map((q) => ({ value: q, label: t(`vat.q.${q}`) }))

  const collected = sum(ds, (d) => d.tva_collectee)
  const deductible = sum(ds, (d) => d.tva_deductible)
  const due = ds.length === 1 ? ds[0].tva_due : r3(collected - deductible)
  const credit = ds.length === 1 ? ds[0].credit_reportable : due < 0 ? r3(-due) : 0
  const sales = { base: sum(ds, (d) => d.ventes.base_ht), nb: ds.reduce((a, d) => a + d.ventes.nb, 0) }
  const purchases = { base: sum(ds, (d) => d.achats.base_ht), nb: ds.reduce((a, d) => a + d.achats.nb, 0) }
  const rate = (v: number, b: number) => (b ? (Math.round((v / b) * 1000) / 10).toLocaleString(lang === 'en' ? 'en-GB' : 'fr-FR') : '0')

  const salesRows: Row[] = ds.flatMap((d) => d.detail_ventes).map((l, i) => ({ ...l, _id: i, nature: l.montant_ttc < 0 ? 'AVOIR' : 'FACTURE' }))
  const purchaseRows: Row[] = ds.flatMap((d) => d.detail_achats).map((l, i) => ({ ...l, _id: i, nature: l.source ?? 'FACTURE' }))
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
  const card = (id: string, label: string, value: number, sub: string, tone: string) => (
    <div data-testid={id} className="rounded-xl border border-line bg-surface p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className={`num mt-1 text-2xl font-semibold ${tone}`}>{m(value)}</div>
      <div className="mt-1 text-sm text-muted">{sub}</div>
    </div>
  )
  const periodLabel = ds.length ? t('vat.periodLabel', { start: ds[0].periode.start, end: ds[ds.length - 1].periode.end }) : undefined

  return (
    <div>
      <PageHeader title={t('nav.i.vat')} subtitle={t('vat.subtitle')} />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Field label={t('vat.year')} htmlFor="vat-year"><SmartSelect id="vat-year" options={yearOpts} value={year} onChange={(v) => v !== null && setYear(Number(v))} /></Field>
        <Field label={t('vat.periodType')} htmlFor="vat-kind"><SmartSelect id="vat-kind" options={kindOpts} value={kind} onChange={(v) => v !== null && setKind(v as Kind)} /></Field>
        {kind === 'month'
          ? <Field label={t('vat.month')} htmlFor="vat-month"><SmartSelect id="vat-month" options={monthOpts} value={month} onChange={(v) => v !== null && setMonth(Number(v))} /></Field>
          : <Field label={t('vat.quarter')} htmlFor="vat-quarter"><SmartSelect id="vat-quarter" options={quarterOpts} value={quarter} onChange={(v) => v !== null && setQuarter(Number(v))} /></Field>}
      </div>
      {error ? <QueryError error={error} onRetry={() => results.forEach((r) => r.refetch())} /> : (
        <div className="space-y-6">
          {periodLabel && <p className="text-sm text-muted">{periodLabel}</p>}
          <div className="grid gap-4 sm:grid-cols-3">
            {card('vat-collected', t('vat.collected'), collected, `${t('vat.salesBase', { base: m(sales.base), nb: sales.nb })} · ${t('vat.effectiveRate', { rate: rate(collected, sales.base) })}`, 'text-info')}
            {card('vat-deductible', t('vat.deductible'), deductible, `${t('vat.purchasesBase', { base: m(purchases.base), nb: purchases.nb })} · ${t('vat.effectiveRate', { rate: rate(deductible, purchases.base) })}`, 'text-warning')}
            {card('vat-payable', due < 0 ? t('vat.credit') : t('vat.payable'), due < 0 ? credit : due, due < 0 ? t('vat.creditNote') : '', due < 0 ? 'text-success' : 'text-danger')}
          </div>
          <p className="text-sm text-muted">{t('vat.note')} {t('vat.noActions')}</p>
          <section data-testid="vat-sales">
            <h2 className="mb-2 text-lg font-semibold">{t('vat.salesDetail')}</h2>
            <DataTable id="vat-sales" rows={salesRows} columns={cols} getRowId={(r) => r._id} loading={loading} exportName="tva-collectee" facets={facets} />
          </section>
          <section data-testid="vat-purchases">
            <h2 className="mb-2 text-lg font-semibold">{t('vat.purchasesDetail')}</h2>
            <DataTable id="vat-purchases" rows={purchaseRows} columns={cols} getRowId={(r) => r._id} loading={loading} exportName="tva-deductible" facets={facets} />
          </section>
        </div>
      )}
    </div>
  )
}
