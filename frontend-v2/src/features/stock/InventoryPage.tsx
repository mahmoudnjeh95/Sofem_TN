import { Flash } from '../../components/Flash'
import { useState } from 'react'
import { Stat, StatGrid } from '../../components/Stat'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from 'recharts'
import { ChartCaption } from '../../components/ChartCaption'
import { axisX, axisY } from '../../lib/chartScale'
import { mayRead } from '../../lib/roles'
import { useT } from '../../i18n'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { api } from '../../lib/api'
import { money, fmtDate } from '../../lib/format'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ScanLine } from 'lucide-react'
import { useMateriaux } from '../../lib/queries'
import { toCsv } from './countLogic'
import { mergeReorder, reorderSuggestions, type MrpRow } from './reorderLogic'
import { useConfirm } from '../../components/confirmContext'
import { getSession } from '../../lib/api'
import { visibleGroups } from '../../app/nav'
import { useCreateDABulk } from '../achats/achatsApi'

type Dash = {
  scope_label?: string
  summary: { materials: number; alerts: number; low_stock: number; value_total: number; mouvements: number; entree_qty: number; sortie_qty: number; net_qty: number }
  alerts_list: { id: number; code: string; nom: string; unite: string; stock_actuel: number; stock_minimum: number; pct_stock: number }[]
  movements: { id: number; type: string; quantite: number; stock_avant: number; stock_apres: number; motif?: string | null; created_at: string; materiau_nom: string; unite?: string; of_numero?: string | null }[]
  timeline: { period_label: string; entree_qty: number; sortie_qty: number }[]
  top_movers: { id: number; code: string; nom: string; unite: string; mouvements: number; quantite_totale: number }[]
}
const PERIODS = ['week', 'month', 'year'] as const
const card = 'rounded-xl border border-line bg-surface p-4'

export function InventoryPage() {
  const { t, i18n } = useT()
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('month')
  const { data, error, refetch, isLoading } = useQuery({ queryKey: ['inventory', 'dashboard', period], queryFn: () => api<Dash>(`/api/inventory/dashboard?period=${period}`), placeholderData: keepPreviousData })
  const mats = useMateriaux()
  // Read-only MRP shortages; roles without access to /api/mrp (403) simply keep the threshold-based list.
  const mrp = useQuery({ queryKey: ['mrp', 'run'], queryFn: () => api<{ rows: MrpRow[] }>('/api/mrp/run'), retry: false, enabled: mayRead(['ADMIN', 'MANAGER', 'CHEF_ATELIER', 'WAREHOUSE_MANAGER']) })
  const reorder = useMemo(() => {
    const suppliers = Object.fromEntries((mats.data ?? []).map((m) => [m.id, m.fournisseur ?? '']))
    return mergeReorder(reorderSuggestions(mats.data ?? []), mrp.data?.rows ?? [], suppliers)
  }, [mats.data, mrp.data])
  // Ticked by default: untick what should wait.
  const [skip, setSkip] = useState<number[]>([])
  const chosen = reorder.filter((r) => !skip.includes(r.id) && r.suggested > 0)
  const canCount = ['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER'].includes((getSession()?.role ?? '').toUpperCase())
  const canRequest = visibleGroups(getSession()?.role ?? '').some((g) => g.items.some((e) => (e.tabs ?? [e as { id: string }]).some((i) => i.id === 'purchaseRequests')))
  const createDA = useCreateDABulk()
  const ask = useConfirm()
  const [asked, setAsked] = useState<{ ok: boolean; text: string } | null>(null)
  async function request() {
    if (!(await ask({ title: t('inv.reorder.request', { n: chosen.length }), message: t('inv.reorder.ask', { n: chosen.length }), confirmLabel: t('inv.reorder.request', { n: chosen.length }), tone: 'primary' }))) return
    setAsked(null)
    try {
      const r = await createDA.mutateAsync(chosen.map((c) => ({ materiau_id: c.id, quantite: c.suggested })))
      setSkip(reorder.map((x) => x.id))
      setAsked({ ok: true, text: t('inv.reorder.requested', { n: r.created }) })
    } catch (e) { setAsked({ ok: false, text: (e as Error).message }) }
  }
  function exportReorder() {
    const csv = toCsv([[t('mat.code'), t('inv.item'), t('inv.stock'), t('inv.reorder.threshold'), t('inv.reorder.suggested'), t('mat.supplier'), t('inv.reorder.source')], ...reorder.map((r) => [r.code, r.nom, r.stock, r.threshold, r.suggested, r.supplier, t(`inv.reorder.source.${r.source}`)])])
    const href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = href; a.download = 'reapprovisionnement.csv'; a.click()
    setTimeout(() => URL.revokeObjectURL(href), 60_000)
  }
  const num = (v: number) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 3 }).format(v)
  const kpis: [string, string, string][] = data ? [
    ['materials', t('inv.kpi.materials'), num(data.summary.materials)],
    ['alerts', t('inv.kpi.alerts'), num(data.summary.alerts)],
    ['low', t('inv.kpi.low'), num(data.summary.low_stock)],
    ['value', t('inv.kpi.value'), money(Number(data.summary.value_total), 'TND', i18n.language)],
    ['moves', t('inv.kpi.moves'), num(data.summary.mouvements)],
    ['in', t('inv.kpi.in'), num(data.summary.entree_qty)],
    ['out', t('inv.kpi.out'), num(data.summary.sortie_qty)],
    ['net', t('inv.kpi.net'), num(data.summary.net_qty)],
  ] : []
  return (
    <div>
      <PageHeader title={t('nav.i.inventory')} subtitle={data?.scope_label}
        actions={<>{canCount && <Link to="/stock/materials?scan=1" className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent"><ScanLine size={16} aria-hidden />{t('mat.scan.open')}</Link>}<div role="group" aria-label={t('inv.periodLabel')} className="inline-flex rounded-md border border-line p-0.5">
          {PERIODS.map((p) => <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} className={`rounded px-3 py-1.5 font-medium ${period === p ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}>{t(`inv.period.${p}`)}</button>)}
        </div></>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : isLoading || !data ? <p className="text-muted">{t('common.loading')}</p> : (
        <div className="space-y-6">
          <StatGrid>{kpis.map(([k, label, v]) => <Stat key={k} testId={`kpi-${k}`} label={label} value={v} />)}</StatGrid>
          <section className={card}>
            <h2 className="mb-3 font-semibold">{t('inv.chart')}</h2>
            {data.timeline.length > 0 && (
              <div className="h-64" dir="ltr"><ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.timeline}>
                  <CartesianGrid stroke="var(--c-border)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="period_label" tick={{ fill: 'var(--c-muted)', fontSize: 12 }} tickLine={false} axisLine={false} {...axisX(t('chart.ax.period'))} />
                  <YAxis tick={{ fill: 'var(--c-muted)', fontSize: 12 }} tickLine={false} axisLine={false} {...axisY(t('chart.ax.qty'), 80)} />
                  <Tooltip contentStyle={{ background: 'var(--c-surface)', border: '1px solid var(--c-border)', color: 'var(--c-fg)' }} />
                  <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-fg)' }} />
                  <Bar dataKey="entree_qty" name={t('inv.in')} fill="var(--c-success)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="sortie_qty" name={t('inv.out')} fill="var(--c-accent)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer></div>
            )}
            {data.timeline.length > 0 && <ChartCaption>{t('chart.read.inv.timeline')}</ChartCaption>}
          </section>
          <div className="grid gap-6 lg:grid-cols-2">
            <section className={card}>
              <h2 className="mb-3 font-semibold">{t('inv.alertsTitle')}</h2>
              {data.alerts_list.length === 0 ? <p className="text-muted">{t('inv.alertsNone')}</p> : (
                <table className="stack-phone w-full"><thead><tr className="text-start text-sm text-muted"><th className="py-1 font-medium">{t('inv.item')}</th><th className="py-1 text-end font-medium">{t('inv.stock')}</th><th className="py-1 text-end font-medium">{t('inv.min')}</th><th className="py-1 text-end font-medium">{t('inv.level')}</th></tr></thead>
                  <tbody>{data.alerts_list.map((a) => <tr key={a.id} className="border-t border-line"><td className="py-1.5">{a.nom}</td><td className="num py-1.5 text-end">{num(a.stock_actuel)} {a.unite}</td><td className="num py-1.5 text-end">{num(a.stock_minimum)}</td><td className="num py-1.5 text-end font-semibold text-danger">{Math.round(a.pct_stock)} %</td></tr>)}</tbody></table>
              )}
            </section>
            <section className={card}>
              <h2 className="mb-3 font-semibold">{t('inv.top')}</h2>
              <ul>{data.top_movers.map((m) => <li key={m.id} className="flex justify-between border-t border-line py-1.5 first:border-0"><span>{m.nom}</span><span className="num text-muted">{m.mouvements} · {num(m.quantite_totale)} {m.unite}</span></li>)}</ul>
            </section>
          </div>
          {!mats.error && (
            <section className={card} aria-label={t('inv.reorder.title')}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{t('inv.reorder.title')}</h2>
                <div className="flex flex-wrap gap-2">
                  {canRequest && chosen.length > 0 && <button type="button" disabled={createDA.isPending} onClick={() => void request()} className="rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('inv.reorder.request', { n: chosen.length })}</button>}
                  {reorder.length > 0 && <button type="button" onClick={exportReorder} className="rounded-md border border-line px-3 py-1.5 text-sm font-medium hover:border-accent">{t('inv.reorder.export')}</button>}
                </div>
              </div>
              <Flash text={asked?.text} error={asked?.ok === false} link={asked?.ok ? { to: '/purchasing/requests', label: t('nav.i.purchaseRequests') } : null} className="mb-3" />
              {reorder.length === 0 ? <p className="text-muted">{t('inv.reorder.none')}</p> : (
                <table className="stack-phone w-full"><thead><tr className="text-start text-sm text-muted"><th className="py-1 font-medium">{t('inv.item')}</th><th className="py-1 text-end font-medium">{t('inv.stock')}</th><th className="py-1 text-end font-medium">{t('inv.reorder.threshold')}</th><th className="py-1 text-end font-medium">{t('inv.reorder.suggested')}</th><th className="py-1 font-medium">{t('mat.supplier')}</th><th className="py-1 font-medium">{t('inv.reorder.source')}</th></tr></thead>
                  <tbody>{reorder.map((r) => <tr key={r.id} className="border-t border-line"><td className="py-1.5">{canRequest ? <label className="flex items-center gap-2"><input type="checkbox" checked={!skip.includes(r.id)} onChange={(e) => setSkip((s) => (e.target.checked ? s.filter((x) => x !== r.id) : [...s, r.id]))} />{r.nom}</label> : r.nom}</td><td className="num py-1.5 text-end">{num(r.stock)} {r.unite}</td><td className="num py-1.5 text-end">{num(r.threshold)}</td><td className="num py-1.5 text-end font-semibold">{num(r.suggested)} {r.unite}</td><td className="py-1.5">{r.supplier}</td><td className="py-1.5 text-sm text-muted">{t(`inv.reorder.source.${r.source}`)}</td></tr>)}</tbody></table>
              )}
            </section>
          )}
          <section className={card}>
            <h2 className="mb-3 font-semibold">{t('inv.recent')}</h2>
            {data.movements.length === 0 ? <p className="text-muted">{t('inv.noMoves')}</p> : (
              <div className="overflow-auto"><table className="stack-phone w-full"><thead><tr className="text-start text-sm text-muted"><th className="py-1 font-medium">{t('inv.date')}</th><th className="py-1 font-medium">{t('inv.type')}</th><th className="py-1 font-medium">{t('inv.item')}</th><th className="py-1 text-end font-medium">{t('inv.qty')}</th><th className="py-1 text-end font-medium">{t('inv.before')}</th><th className="py-1 text-end font-medium">{t('inv.after')}</th><th className="py-1 font-medium">{t('inv.reason')}</th></tr></thead>
                <tbody>{data.movements.map((m) => <tr key={m.id} className="border-t border-line"><td className="num py-1.5">{fmtDate(m.created_at)}</td><td className="py-1.5">{t(`inv.moveType.${m.type}`, { defaultValue: m.type })}</td><td className="py-1.5">{m.materiau_nom}</td><td className="num py-1.5 text-end">{num(m.quantite)} {m.unite}</td><td className="num py-1.5 text-end">{num(m.stock_avant)}</td><td className="num py-1.5 text-end">{num(m.stock_apres)}</td><td className="py-1.5">{m.of_numero ?? m.motif ?? ''}</td></tr>)}</tbody></table></div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
