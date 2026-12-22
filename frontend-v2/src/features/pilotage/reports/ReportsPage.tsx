import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from 'recharts'
import { ChartCaption } from '../../../components/ChartCaption'
import { axisX, axisY } from '../../../lib/chartScale'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { DateInput } from '../../../components/DateInput'
import { api } from '../../../lib/api'

type Row = Record<string, string | number | null>
type Def = { id: string; group: 'production' | 'people' | 'stock'; path: string; cols: { key: string; label: string; suffix?: string }[] }
const REPORTS: Def[] = [
  { id: 'mensuelle', group: 'production', path: '/api/rapports/production-mensuelle', cols: [{ key: 'mois', label: 'mois' }, { key: 'total', label: 'total' }, { key: 'completes', label: 'completes' }] },
  { id: 'operateurs', group: 'people', path: '/api/rapports/operateurs', cols: [{ key: 'operateur', label: 'operateur' }, { key: 'specialite', label: 'specialite' }, { key: 'total_ops', label: 'ops' }, { key: 'etapes_completes', label: 'etapes' }, { key: 'duree_moy_min', label: 'duree' }] },
  { id: 'stock', group: 'stock', path: '/api/rapports/stock-alertes', cols: [{ key: 'code', label: 'code' }, { key: 'nom', label: 'nom' }, { key: 'unite', label: 'unite' }, { key: 'stock_actuel', label: 'stock' }, { key: 'stock_minimum', label: 'min' }, { key: 'pct', label: 'pct', suffix: ' %' }] },
]
const GROUPS = ['production', 'people', 'stock'] as const
const card = 'rounded-xl border border-line bg-surface p-4'

export function ReportsPage() {
  const { t } = useT()
  const [sel, setSel] = useState<string | null>(null)
  const [du, setDu] = useState('')
  const [au, setAu] = useState('')
  const def = REPORTS.find((r) => r.id === sel)
  const dated = !!def && def.group !== 'stock'   // stock alerts are about now
  const period = dated ? { du: du || undefined, au: au || undefined } : {}
  const { data, isFetching, error, refetch } = useQuery({ queryKey: ['rapports', sel, period], queryFn: () => api<Row[]>(def!.path, { params: period }), enabled: !!def })
  const columns: Col<Row>[] = (def?.cols ?? []).map((c) => ({
    id: c.key, header: t(`rpt.col.${c.label}`), accessor: (r) => r[c.key] ?? '',
    cell: (r) => (r[c.key] == null ? '—' : `${r[c.key]}${c.suffix ?? ''}`),
  }))
  const chartData = def?.id === 'mensuelle' ? (data ?? []) : []
  return (
    <div>
      <PageHeader title={t('nav.i.reports')} subtitle={t('rpt.subtitle')} />
      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <section className={`${card} space-y-4`} aria-label={t('rpt.catalogue')}>
          {GROUPS.map((g) => (
            <div key={g}>
              <h2 className="mb-2 text-sm font-semibold uppercase text-muted">{t(`rpt.group.${g}`)}</h2>
              <ul className="space-y-2">
                {REPORTS.filter((r) => r.group === g).map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => setSel(r.id)} aria-pressed={sel === r.id}
                      className={`w-full rounded-md border p-3 text-start hover:border-accent ${sel === r.id ? 'border-accent bg-accent-bg' : 'border-line'}`}>
                      <span className="block font-medium">{t(`rpt.r.${r.id}`)}</span>
                      <span className="block text-sm text-muted">{t(`rpt.r.${r.id}.desc`)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
        <div className="space-y-4">
          {!sel ? <p className={`${card} text-muted`}>{t('rpt.pick')}</p> : (
            <section className={card}>
              <h2 className="mb-1 font-semibold">{t(`rpt.r.${sel}`)}</h2>
              <div className="flex flex-wrap items-center gap-3">
                {dated && (['du', 'au'] as const).map((k) => (
                  <label key={k} className="text-sm font-medium">{t(`rpt.${k}`)}
                    <DateInput value={k === 'du' ? du : au} onChange={(e) => (k === 'du' ? setDu : setAu)(e.target.value)} className={`${inputCls} mt-1`} />
                  </label>
                ))}
                <button type="button" onClick={() => refetch()} disabled={isFetching}
                  className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('rpt.refresh')}</button>
                <span className="text-sm text-muted">{t('rpt.formats')}</span>
              </div>
            </section>
          )}
          {def && (error ? <QueryError error={error} onRetry={() => refetch()} /> : (
            <section className={card} aria-label={t('rpt.preview')}>
              <h2 className="mb-3 font-semibold">{t('rpt.preview')}{data && <span className="ms-2 text-sm font-normal text-muted">{t('rpt.rows', { count: data.length })}</span>}</h2>
              {chartData.length > 0 && (
                <div className="mb-4">
                  <h3 className="mb-2 text-sm font-semibold">{t('rpt.chart')}</h3>
                  <div className="h-64" dir="ltr"><ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid stroke="var(--c-border)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="mois" tick={{ fill: 'var(--c-muted)', fontSize: 12 }} tickLine={false} axisLine={false} {...axisX(t('chart.ax.month'))} />
                      <YAxis allowDecimals={false} tick={{ fill: 'var(--c-muted)', fontSize: 12 }} tickLine={false} axisLine={false} {...axisY(t('chart.ax.ofs'), 72)} />
                      <Tooltip contentStyle={{ background: 'var(--c-surface)', border: '1px solid var(--c-border)', color: 'var(--c-fg)' }} />
                      <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-fg)' }} />
                      <Bar dataKey="total" name={t('rpt.col.total')} fill="var(--c-accent)" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="completes" name={t('rpt.col.completes')} fill="var(--c-success)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer></div>
                  <ChartCaption>{t('chart.read.rpt.of')}</ChartCaption>
                </div>
              )}
              {data && data.length === 0 && def.id === 'stock' ? <p className="text-success">{t('rpt.stockOk')}</p>
                : data && data.length === 0 ? <p className="text-muted">{t('rpt.empty')}</p>
                : <DataTable id={`rpt-${def.id}`} rows={data ?? []} columns={columns} getRowId={(r) => String(r[def.cols[0].key] ?? '') + String(r.id ?? '')} loading={isFetching && !data} exportName={`rapport_${def.id}`} />}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
