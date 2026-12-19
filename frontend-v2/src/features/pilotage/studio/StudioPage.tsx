import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Area, Bar, Legend, BarChart, CartesianGrid, Cell, ComposedChart, Layer, Line, ReferenceLine, Sankey, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../../../lib/api'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { axisX, axisY, compactMoney, moneyAxis } from '../../../lib/chartScale'
import { ChartKey } from '../../../components/ChartCaption'
import { axisTick, gridStroke, legendStyle, num, tipStyle, useAna, useFmt } from '../analytics/chartKit'
import { ChartBox, Kpi, KpiGrid, Load, Section } from '../analytics/ui'
import { exportImage } from './exportImage'
import { drawReportCard, downloadCanvas } from './reportCard'
import { cashForecast, moneyFlow, NEUTRAL, simulate, waterfall, weekLabel, weightedDelay, type Capacity, type Echeancier, type Scrap, loadTone, type LoadTone, type Operations, type Profit, type Scenario } from './studioLogic'

const PortfolioCloud = lazy(() => import('./PortfolioCloud'))
const WorkshopTwin = lazy(() => import('./WorkshopTwin'))

const SEV = { high: 'border-danger text-danger', medium: 'border-warning text-warning', low: 'border-line text-muted' } as const
const AGE_COLOR = ['var(--color-success)', 'var(--color-info)', 'var(--color-warning)', 'var(--color-warning)', 'var(--color-danger)']

function ExportBtn({ target, name }: { target: React.RefObject<HTMLElement | null>; name: string }) {
  const { t } = useT()
  return <button type="button" onClick={() => target.current && void exportImage(target.current, name)} className="rounded-md border border-line px-2 py-1 text-sm hover:bg-surface-3">{t('studio.png')}</button>
}

function Actions({ d }: { d: Profit }) {
  const { t } = useT()
  const f = useFmt()
  if (d.actions.length === 0) return <p className="text-muted">{t('studio.actions.none')}</p>
  return (
    <ol className="space-y-2">
      {d.actions.map((a, i) => (
        <li key={`${a.kind}-${i}`} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border-s-4 bg-surface-2 px-3 py-2 ${SEV[a.severity]}`}>
          <span className="min-w-0 text-fg">
            <span className="font-semibold">{t(`studio.act.${a.kind}`, { ...a.params, amount: f.m(a.params.amount), loss: f.m(a.params.loss), gain: f.m(a.params.gain) })}</span>
            <span className="ms-2 text-sm text-muted">{t(`studio.sev.${a.severity}`)}</span>
          </span>
          <span className="flex items-center gap-3"><span className="num font-semibold text-fg">{f.m(a.impact)}</span><Link to={a.link} className="text-accent underline">{t('studio.act.open')}</Link></span>
        </li>
      ))}
    </ol>
  )
}

function Simulator({ d }: { d: Profit }) {
  const { t } = useT()
  const f = useFmt()
  const [s, setS] = useState<Scenario>(NEUTRAL)
  const dso = useMemo(() => weightedDelay(d.clients), [d.clients])
  const r = simulate(d.totals, dso, s)
  const sliders: [keyof Scenario, number, number, string][] = [['price', -20, 20, '%'], ['materials', -20, 30, '%'], ['labour', -20, 30, '%'], ['volume', -30, 50, '%'], ['payDays', -30, 30, 'j']]
  return (
    <div className="space-y-6">
      <div className="grid gap-x-8 gap-y-3 md:grid-cols-2">
        {sliders.map(([k, min, max, unit]) => (
          <label key={k} className="block">
            <span className="flex justify-between text-sm"><span>{t(`studio.sim.${k}`)}</span><span className="num font-semibold">{s[k] > 0 ? '+' : ''}{s[k]} {unit === 'j' ? t('studio.sim.days') : unit}</span></span>
            <input type="range" min={min} max={max} step={1} value={s[k]} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} className="w-full accent-[var(--color-accent)]" />
          </label>
        ))}
        <div className="flex items-end"><button type="button" onClick={() => setS(NEUTRAL)} className="rounded-md border border-line px-3 py-1.5 text-sm hover:bg-surface-3">{t('studio.sim.reset')}</button></div>
      </div>
      <KpiGrid>
        <Kpi id="simRevenue" label={t('studio.sim.revenue')} value={f.m(r.revenue)} />
        <Kpi id="simMargin" label={t('studio.sim.margin')} value={f.m(r.margin)} sub={r.marginPct == null ? undefined : f.pct(r.marginPct)} tone={r.margin < 0 ? 'danger' : undefined} />
        <Kpi id="simDelta" label={t('studio.sim.dMargin')} value={`${r.dMargin > 0 ? '+' : ''}${f.m(r.dMargin)}`} tone={r.dMargin > 0.5 ? 'success' : r.dMargin < -0.5 ? 'danger' : undefined} />
        <Kpi id="simCash" label={t('studio.sim.cash')} value={f.m(r.tiedCash)} sub={`${r.dTiedCash > 0 ? '+' : ''}${f.m(r.dTiedCash)} · ${t('studio.sim.dso', { n: f.n(dso + s.payDays, 0) })}`} tone={r.dTiedCash > 0.5 ? 'danger' : r.dTiedCash < -0.5 ? 'success' : undefined} />
      </KpiGrid>
    </div>
  )
}


const FLOW_COLOR: Record<string, string> = { revenue: 'var(--color-info)', materials: 'var(--color-warning)', labour: 'var(--color-warning)', subcontracting: 'var(--color-warning)', overhead: 'var(--color-warning)', margin: 'var(--color-success)' }

function FlowNode({ x, y, width, height, payload }: { x: number; y: number; width: number; height: number; payload: { name: string; key: string; value: number } }) {
  const right = payload.key !== 'revenue'
  return (
    <Layer>
      <rect x={x} y={y} width={width} height={height} rx={3} fill={FLOW_COLOR[payload.key]} />
      <text x={right ? x - 8 : x + width + 8} y={y + height / 2} textAnchor={right ? 'end' : 'start'} dominantBaseline="middle" fill="var(--color-fg)" fontSize={12}>{payload.name}</text>
    </Layer>
  )
}

function MoneyFlow({ d }: { d: Profit }) {
  const { t } = useT()
  const f = useFmt()
  const ref = useRef<HTMLDivElement>(null)
  const flow = moneyFlow(d.totals, { revenue: t('studio.wf.revenue'), materials: t('studio.wf.materials'), labour: t('studio.wf.labour'), subcontracting: t('studio.wf.subcontracting'), overhead: t('studio.wf.overhead'), margin: t('studio.wf.margin') })
  return (
    <Section title={t('studio.flow.title')} actions={<ExportBtn target={ref} name="studio-flux-argent" />}>
      <div ref={ref} dir="ltr">
        <ChartBox read={t('chart.read.studio.flow')} label={t('studio.flow.title')} empty={!flow} height="h-72">
          <Sankey data={flow ?? { nodes: [], links: [] }} nodePadding={28} nodeWidth={14} margin={{ left: 12, right: 150, top: 8, bottom: 8 }}
            node={FlowNode as never} link={{ stroke: 'var(--color-muted)', strokeOpacity: 0.25 }}>
            <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} />
          </Sankey>
        </ChartBox>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">{(['revenue', 'cost', 'margin'] as const).map((k) => <li key={k} className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-3 rounded-sm" style={{ background: k === 'revenue' ? 'var(--color-info)' : k === 'cost' ? 'var(--color-warning)' : 'var(--color-success)' }} />{t(`studio.flow.key.${k}`)}</li>)}</ul>
      <p className="mt-1 text-sm text-muted">{t('studio.flow.hint')}</p>
    </Section>
  )
}

function CashForecast() {
  const { t, i18n } = useT()
  const f = useFmt()
  const ref = useRef<HTMLDivElement>(null)
  const [slip, setSlip] = useState(14)
  const [cut, setCut] = useState(10)
  const q = useQuery({ queryKey: ['studio', 'echeancier'], queryFn: () => api<Echeancier>('/api/tresorerie/echeancier?jours=91') })
  return (
    <Section title={t('studio.cash.title')} actions={<ExportBtn target={ref} name="studio-prevision-tresorerie" />}>
      <Load q={q}>
        {(e) => {
          const r = cashForecast(e, slip, cut)
          const data = r.points.map((p) => ({ ...p, band: [Math.min(p.prudent, p.scheduled), Math.max(p.prudent, p.scheduled)] as [number, number] }))
          return (
            <div className="space-y-4">
              <p className="text-sm text-muted">{t('studio.cash.hint')}</p>
              <div className="grid gap-x-8 gap-y-3 md:grid-cols-2">
                <label className="block"><span className="flex justify-between text-sm"><span>{t('studio.cash.slip')}</span><span className="num font-semibold">{slip} {t('studio.sim.days')}</span></span>
                  <input type="range" min={0} max={60} step={7} value={slip} onChange={(ev) => setSlip(Number(ev.target.value))} className="w-full accent-[var(--color-accent)]" /></label>
                <label className="block"><span className="flex justify-between text-sm"><span>{t('studio.cash.cut')}</span><span className="num font-semibold">{cut} %</span></span>
                  <input type="range" min={0} max={50} step={5} value={cut} onChange={(ev) => setCut(Number(ev.target.value))} className="w-full accent-[var(--color-accent)]" /></label>
              </div>
              <KpiGrid>
                <Kpi id="cashNow" label={t('studio.cash.now')} value={f.m(e.solde_actuel)} />
                <Kpi id="cashEnd" label={t('studio.cash.end')} value={f.m(r.points.at(-1)?.prudent ?? 0)} sub={`${t('studio.cash.scheduled')}: ${f.m(r.points.at(-1)?.scheduled ?? 0)}`} />
                <Kpi id="cashLow" label={t('studio.cash.low')} value={f.m(Number.isFinite(r.lowest) ? r.lowest : 0)} tone={r.lowest < 0 ? 'danger' : undefined} />
                <Kpi id="cashAlert" label={t('studio.cash.alert')} value={r.firstNegative ? r.firstNegative.week : t('studio.cash.ok')} tone={r.firstNegative ? 'danger' : 'success'} />
              </KpiGrid>
              <div ref={ref}>
                <ChartBox read={t('chart.read.studio.cash')} label={t('studio.cash.title')} height="h-72">
                  <ComposedChart data={data}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="week" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v: string) => v.slice(5)} {...axisX(t('chart.ax.week'))} />
                    <YAxis tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v: number) => (v === 0 ? '0' : compactMoney(v, i18n.language))} {...axisY(t('chart.ax.balance'), 96)} />
                    <Tooltip contentStyle={tipStyle} formatter={(v) => (Array.isArray(v) ? `${f.m(v[0])} → ${f.m(v[1])}` : f.m(v))} />
                    <Legend wrapperStyle={legendStyle} />
                    <ReferenceLine y={0} stroke="var(--color-danger)" strokeDasharray="4 4" />
                    <Area dataKey="band" name={t('studio.cash.band')} stroke="none" fill="var(--color-accent)" fillOpacity={0.15} />
                    <Line dataKey="scheduled" name={t('studio.cash.scheduled')} stroke="var(--color-info)" strokeWidth={2} dot={false} />
                    <Line dataKey="prudent" name={t('studio.cash.prudent')} stroke="var(--color-danger)" strokeWidth={2} dot={{ r: 3 }} />
                  </ComposedChart>
                </ChartBox>
              </div>
            </div>
          )
        }}
      </Load>
    </Section>
  )
}

function ProfitSections({ d }: { d: Profit }) {
  const { t, i18n } = useT()
  const f = useFmt()
  const wfRef = useRef<HTMLDivElement>(null)
  const parRef = useRef<HTMLDivElement>(null)
  const wf = waterfall(d.totals, { revenue: t('studio.wf.revenue'), materials: t('studio.wf.materials'), labour: t('studio.wf.labour'), subcontracting: t('studio.wf.subcontracting'), overhead: t('studio.wf.overhead'), margin: t('studio.wf.margin') })
  const [by, setBy] = useState<'clients' | 'products'>('clients')
  const par = by === 'clients' ? d.pareto_clients : d.pareto_products
  return (
    <>
      <Section title={t('studio.actions.title')}><Actions d={d} /></Section>
      <Section title={t('studio.sim.title')}><p className="mb-3 text-sm text-muted">{t('studio.sim.hint')}</p><Simulator d={d} /></Section>
      <Section title={t('studio.wf.title')} actions={<ExportBtn target={wfRef} name="studio-cascade-marge" />}>
        <div ref={wfRef}>
          <ChartBox read={t('chart.read.studio.wf')} label={t('studio.wf.title')} empty={num(d.totals.revenue) <= 0}>
            <BarChart data={wf}>
              <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.step'))} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis([num(d.totals.revenue)], i18n.language)} {...axisY(t('chart.ax.amount'), 96)} />
              <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} cursor={false} />
              <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
              <Bar dataKey="value" stackId="w" name={t('studio.amount')} radius={[4, 4, 0, 0]}>
                {wf.map((s) => <Cell key={s.key} fill={s.key === 'revenue' ? 'var(--color-info)' : s.key === 'margin' ? (num(d.totals.margin) >= 0 ? 'var(--color-success)' : 'var(--color-danger)') : 'var(--color-warning)'} />)}
              </Bar>
            </BarChart>
          </ChartBox>
          <ChartKey items={[{ label: t('studio.wf.revenue'), color: 'var(--color-info)' }, { label: t('studio.wf.costs'), color: 'var(--color-warning)' }, { label: t('studio.wf.margin'), color: num(d.totals.margin) >= 0 ? 'var(--color-success)' : 'var(--color-danger)' }]} />
        </div>
        <p className="mt-2 text-sm text-muted">{t('studio.wf.sub', { pct: d.totals.margin_pct == null ? '—' : f.pct(d.totals.margin_pct) })}</p>
      </Section>
      <MoneyFlow d={d} />
      <CashForecast />
      <Section title={t('studio.par.title')} actions={<div className="flex items-center gap-2">
        {(['clients', 'products'] as const).map((k) => <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)} className={`rounded-md border px-2 py-1 text-sm ${by === k ? 'border-accent text-accent' : 'border-line text-muted'}`}>{t(`studio.par.${k}`)}</button>)}
        <ExportBtn target={parRef} name={`studio-pareto-${by}`} /></div>}>
        <div ref={parRef}>
          <ChartBox read={t('chart.read.studio.par')} label={t('studio.par.title')} empty={par.length === 0} height="h-72">
            <ComposedChart data={par.map((r) => ({ ...r, revenue: num(r.revenue) }))}>
              <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="nom" tick={axisTick} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => (v.length > 10 ? `${v.slice(0, 9)}…` : v)} {...axisX(t('chart.ax.item'))} />
              <YAxis yAxisId="a" tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(par.map((r) => num(r.revenue)), i18n.language)} {...axisY(t('chart.ax.amount'), 96)} />
              <YAxis yAxisId="b" orientation="right" domain={[0, 100]} tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v}%`} {...axisY(t('chart.ax.share'), 72, true)} />
              <Tooltip contentStyle={tipStyle} formatter={(v, n) => (n === t('studio.par.cum') ? `${v} %` : f.m(v))} />
              <Legend wrapperStyle={legendStyle} />
              <Bar yAxisId="a" dataKey="revenue" name={t('ana.revenue')} fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
              <Line yAxisId="b" dataKey="cum_pct" name={t('studio.par.cum')} stroke="var(--color-danger)" strokeWidth={2} dot={{ r: 3 }} />
            </ComposedChart>
          </ChartBox>
        </div>
      </Section>
      <Section title={t('studio.cloud.title')}>
        <p className="mb-3 text-sm text-muted">{t('studio.cloud.hint')}</p>
        {d.clients.length === 0 ? <p className="text-muted">{t('ana.noData')}</p> : (
          <Suspense fallback={<p className="text-muted">{t('common.loading')}</p>}><PortfolioCloud clients={d.clients} /></Suspense>
        )}
        {d.clients.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-accent">{t('studio.table')}</summary>
            <div className="mt-2 overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-start text-muted"><th className="p-1 text-start">{t('studio.col.client')}</th><th className="p-1 text-end">{t('ana.revenue')}</th><th className="p-1 text-end">{t('ana.marginPct')}</th><th className="p-1 text-end">{t('studio.col.days')}</th><th className="p-1 text-end">{t('studio.col.owed')}</th><th className="p-1 text-end">{t('studio.col.overdue')}</th></tr></thead>
              <tbody>{d.clients.map((c) => <tr key={c.id} className="border-t border-line"><td className="p-1">{c.nom}</td><td className="num p-1 text-end">{f.m(c.revenue)}</td><td className="num p-1 text-end">{c.margin_pct == null ? '—' : f.pct(c.margin_pct)}</td><td className="num p-1 text-end">{c.avg_delay_days == null ? '—' : f.n(c.avg_delay_days, 0)}</td><td className="num p-1 text-end">{f.m(c.outstanding)}</td><td className="num p-1 text-end">{f.m(c.overdue)}</td></tr>)}</tbody>
            </table></div>
          </details>
        )}
      </Section>
    </>
  )
}

function OperationsSections({ o }: { o: Operations }) {
  const { t, i18n } = useT()
  const f = useFmt()
  const ageRef = useRef<HTMLDivElement>(null)
  const ageing = o.ageing.map((a) => ({ ...a, label: t(`studio.age.${a.bucket}`), amount: num(a.amount) }))
  const dl = o.delivery
  return (
    <>
      <Section title={t('studio.age.title')} actions={<ExportBtn target={ageRef} name="studio-creances-anciennete" />}>
        <div ref={ageRef}>
          <ChartBox read={t('chart.read.studio.age')} label={t('studio.age.title')} empty={ageing.every((a) => a.amount === 0)}>
            <BarChart data={ageing}>
              <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.age'))} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(ageing.map((a) => a.amount), i18n.language)} {...axisY(t('chart.ax.amount'), 96)} />
              <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} cursor={false} />
              <Bar dataKey="amount" name={t('studio.amount')} radius={[4, 4, 0, 0]}>{ageing.map((a, i) => <Cell key={a.bucket} fill={AGE_COLOR[i]} />)}</Bar>
            </BarChart>
          </ChartBox>
          <ChartKey items={ageing.map((a, i) => ({ label: a.label, color: AGE_COLOR[i] }))} />
        </div>
      </Section>
      <Section title={t('studio.del.title')}>
        <KpiGrid>
          <Kpi id="otd" label={t('studio.del.onTime')} value={dl.on_time_pct == null ? '—' : f.pct(dl.on_time_pct, 0)} sub={t('studio.del.of', { n: dl.completed_90d })} tone={dl.on_time_pct != null && dl.on_time_pct < 80 ? 'danger' : undefined} />
          <Kpi id="lateOpen" label={t('studio.del.lateOpen')} value={String(dl.late_open)} tone={dl.late_open > 0 ? 'warning' : undefined} />
          <Kpi id="lateValue" label={t('studio.del.lateValue')} value={f.m(dl.late_open_value)} />
          <Kpi id="doneCount" label={t('studio.del.done')} value={String(dl.completed_90d)} />
        </KpiGrid>
        {dl.late_list.length > 0 && (
          <ul className="mt-3 divide-y divide-line">
            {dl.late_list.map((l) => <li key={l.numero} className="flex flex-wrap justify-between gap-2 py-1.5 text-sm"><span><span className="font-semibold">{l.numero}</span> · {l.produit} {l.client && `· ${l.client}`}</span><span className="num text-danger">{t('studio.del.late', { n: l.days_late })} · {f.m(l.value)}</span></li>)}
          </ul>
        )}
      </Section>
      <Section title={t('studio.twin.title')}>
        <p className="mb-3 text-sm text-muted">{t('studio.twin.hint')}</p>
        {o.machines.length === 0 ? <p className="text-muted">{t('ana.noData')}</p> : (
          <Suspense fallback={<p className="text-muted">{t('common.loading')}</p>}><WorkshopTwin machines={o.machines} /></Suspense>
        )}
        {o.machines.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-accent">{t('studio.table')}</summary>
            <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">{o.machines.map((m) => <li key={m.id}>{m.nom} · {m.etat} · {t('studio.twin.ops', { n: m.ops_30d })}</li>)}</ul>
          </details>
        )}
      </Section>
    </>
  )
}


const LOAD_CLS: Record<LoadTone, string> = { none: 'text-muted', ok: 'bg-success/20', busy: 'bg-warning/30', over: 'bg-danger/30 font-semibold' }

function CapacitySection() {
  const { t } = useT()
  const f = useFmt()
  const [hours, setHours] = useState('40')
  const q = useAna<Capacity>(`/studio/capacity?heures=${hours}`, [hours])
  return (
    <Section title={t('studio.cap.title')} actions={<PeriodSelectHours value={hours} onChange={setHours} />}>
      <Load q={q}>
        {(c) => (
          <div className="space-y-4">
            <p className="text-sm text-muted">{t('studio.cap.hint', { h: c.hours_per_week })}</p>
            {c.machines.length === 0 ? <p className="text-muted">{t('ana.noData')}</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-separate border-spacing-1 text-sm">
                  <thead><tr><th className="text-start font-medium text-muted">{t('studio.cap.machine')}</th>
                    {Array.from({ length: c.weeks }, (_, i) => <th key={i} className="num font-medium text-muted">{weekLabel(c.week_start, i)}</th>)}</tr></thead>
                  <tbody>
                    {c.machines.map((m) => (
                      <tr key={m.id}>
                        <th scope="row" className="text-start font-medium">{m.nom}</th>
                        {m.load.map((pct, i) => (
                          <td key={i} title={t('studio.cap.cell', { h: m.hours[i], pct: f.n(pct, 0) })} className={`num rounded px-1 py-1.5 text-center ${LOAD_CLS[loadTone(pct)]}`}>
                            {pct > 0 ? `${f.n(Math.min(pct, 999), 0)}%${pct > 100 ? ' ▲' : ''}` : '·'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {(['ok', 'busy', 'over'] as LoadTone[]).map((k) => <li key={k} className="flex items-center gap-1.5"><span aria-hidden className={`inline-block size-3 rounded-sm ${LOAD_CLS[k].split(' ')[0]}`} />{t(`studio.cap.${k}`)}</li>)}
            </ul>
            <h3 className="font-semibold">{t('studio.cap.risk')}</h3>
            {c.at_risk.length === 0 ? <p className="text-muted">{t('studio.cap.none')}</p> : (
              <ul className="divide-y divide-line">
                {c.at_risk.map((r) => (
                  <li key={r.numero} className="flex flex-wrap justify-between gap-2 py-1.5 text-sm">
                    <span><span className="font-semibold">{r.numero}</span> · {r.produit}{r.client && ` · ${r.client}`}</span>
                    <span className="num text-danger">{t('studio.cap.riskLine', { machine: r.machine, pct: f.n(Math.min(r.load, 999), 0), date: r.date_echeance })} · {f.m(r.value)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Load>
    </Section>
  )
}

function PeriodSelectHours({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useT()
  return (
    <label className="flex items-center gap-2 text-sm">{t('studio.cap.hours')}
      <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-md border border-line bg-surface px-2 py-1">
        {['35', '40', '48', '80', '120'].map((h) => <option key={h} value={h}>{h} h</option>)}
      </select>
    </label>
  )
}

function ScrapSection() {
  const { t, i18n } = useT()
  const f = useFmt()
  const ref = useRef<HTMLDivElement>(null)
  const q = useAna<Scrap>('/studio/scrap')
  return (
    <Section title={t('studio.scrap.title')} actions={<ExportBtn target={ref} name="studio-cout-rebuts" />}>
      <Load q={q}>
        {(d) => (
          <div className="space-y-4">
            <p className="text-sm text-muted">{t('studio.scrap.hint')}</p>
            <KpiGrid>
              <Kpi id="scrapCost" label={t('studio.scrap.cost')} value={f.m(d.total_cost)} tone={num(d.total_cost) > 0 ? 'danger' : undefined} />
              <Kpi id="scrapRate" label={t('studio.scrap.rate')} value={d.scrap_rate_pct == null ? '—' : f.pct(d.scrap_rate_pct)} />
              <Kpi id="scrapUnits" label={t('studio.scrap.units')} value={f.n(d.scrap_units, 0)} />
            </KpiGrid>
            <div ref={ref} className="grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 font-semibold">{t('studio.scrap.byProduct')}</h3>
                <ChartBox read={t('chart.read.studio.scrap1')} label={t('studio.scrap.byProduct')} empty={d.by_product.length === 0} height="h-72">
                  <BarChart data={d.by_product.map((p) => ({ ...p, cost: num(p.cost) }))} layout="vertical" margin={{ left: 24 }}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(d.by_product.map((p) => num(p.cost)), i18n.language)} width={undefined} {...axisX(t('chart.ax.cost'))} />
                    <YAxis type="category" dataKey="nom" tick={axisTick} tickLine={false} axisLine={false} {...axisY(t('chart.ax.product'), 146)} />
                    <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} cursor={false} />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar dataKey="cost" name={t('studio.scrap.cost')} fill="var(--color-danger)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ChartBox>
              </div>
              <div>
                <h3 className="mb-2 font-semibold">{t('studio.scrap.byMonth')}</h3>
                <ChartBox read={t('chart.read.studio.scrap2')} label={t('studio.scrap.byMonth')} empty={d.by_month.length === 0} height="h-72">
                  <BarChart data={d.by_month.map((m) => ({ ...m, cost: num(m.cost) }))}>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="mois" tick={axisTick} tickLine={false} axisLine={false} {...axisX(t('chart.ax.month'))} />
                    <YAxis tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(d.by_month.map((m) => num(m.cost)), i18n.language)} {...axisY(t('chart.ax.cost'), 96)} />
                    <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} cursor={false} />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar dataKey="cost" name={t('studio.scrap.cost')} fill="var(--color-danger)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartBox>
              </div>
            </div>
            {d.by_defect.length > 0 && (
              <div>
                <h3 className="mb-1 font-semibold">{t('studio.scrap.byDefect')}</h3>
                <ul className="flex flex-wrap gap-2 text-sm">{d.by_defect.map((x) => <li key={x.defect} className="rounded-full border border-line px-3 py-1">{x.defect} <span className="num font-semibold">×{x.n}</span></li>)}</ul>
              </div>
            )}
          </div>
        )}
      </Load>
    </Section>
  )
}

function ReportButton({ profit, ops }: { profit?: Profit; ops?: Operations }) {
  const { t, i18n } = useT()
  const f = useFmt()
  if (!profit) return null
  const make = () => {
    const owed = profit.clients.reduce((a, c) => a + num(c.outstanding), 0)
    const overdue = profit.clients.reduce((a, c) => a + num(c.overdue), 0)
    const today = new Date().toLocaleDateString(i18n.language === 'en' ? 'en-GB' : i18n.language === 'ar' ? 'ar-TN' : 'fr-FR', { year: 'numeric', month: 'long', day: 'numeric' })
    const card = drawReportCard({
      title: t('studio.card.title'), subtitle: `${t('studio.card.period')} · ${today}`, rtl: i18n.language === 'ar',
      kpis: [{ label: t('studio.kpi.revenue'), value: f.m(profit.totals.revenue) }, { label: t('studio.kpi.margin'), value: f.m(profit.totals.margin), tone: num(profit.totals.margin) < 0 ? 'bad' : 'good' },
        { label: t('studio.kpi.marginPct'), value: profit.totals.margin_pct == null ? '—' : f.pct(profit.totals.margin_pct) }, { label: t('studio.kpi.owed'), value: f.m(owed), tone: overdue > 0 ? 'bad' : undefined }],
      actionsTitle: t('studio.actions.title'),
      actions: profit.actions.length ? profit.actions.map((a) => t(`studio.act.${a.kind}`, { ...a.params, amount: f.m(a.params.amount), loss: f.m(a.params.loss), gain: f.m(a.params.gain) })) : [t('studio.actions.none')],
      ageTitle: t('studio.age.title'),
      ageing: (ops?.ageing ?? []).map((a) => ({ label: t(`studio.age.${a.bucket}`), amount: num(a.amount), text: f.m(a.amount) })),
      footer: t('studio.card.footer'),
    })
    downloadCanvas(card, 'sofem-fiche-mensuelle')
  }
  return <button type="button" onClick={make} className="rounded-md bg-accent px-3 py-2 font-medium text-white hover:opacity-90">{t('studio.card.button')}</button>
}

export function StudioPage() {
  const { t } = useT()
  const f = useFmt()
  const profit = useAna<Profit>('/studio/profit')
  const ops = useAna<Operations>('/studio/operations')
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.studio')} subtitle={t('studio.subtitle')} actions={<ReportButton profit={profit.data} ops={ops.data} />} />
      <Load q={profit}>
        {(d) => (
          <>
            <KpiGrid>
              <Kpi id="revenue" label={t('studio.kpi.revenue')} value={f.m(d.totals.revenue)} />
              <Kpi id="margin" label={t('studio.kpi.margin')} value={f.m(d.totals.margin)} tone={num(d.totals.margin) < 0 ? 'danger' : undefined} />
              <Kpi id="marginPct" label={t('studio.kpi.marginPct')} value={d.totals.margin_pct == null ? '—' : f.pct(d.totals.margin_pct)} />
              <Kpi id="owed" label={t('studio.kpi.owed')} value={f.m(d.clients.reduce((a, c) => a + num(c.outstanding), 0))} sub={t('studio.kpi.overdue', { m: f.m(d.clients.reduce((a, c) => a + num(c.overdue), 0)) })} />
            </KpiGrid>
            <ProfitSections d={d} />
          </>
        )}
      </Load>
      <Load q={ops}>{(o) => <OperationsSections o={o} />}</Load>
      <CapacitySection />
      <ScrapSection />
    </div>
  )
}
