import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Tooltip, XAxis, YAxis } from 'recharts'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { moneyAxis } from '../../../lib/chartScale'
import { axisTick, gridStroke, num, tipStyle, useAna, useFmt } from '../analytics/chartKit'
import { ChartBox, Kpi, KpiGrid, Load, Section } from '../analytics/ui'
import { exportImage } from './exportImage'
import { NEUTRAL, simulate, waterfall, weightedDelay, type Operations, type Profit, type Scenario } from './studioLogic'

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
          <ChartBox label={t('studio.wf.title')} empty={num(d.totals.revenue) <= 0}>
            <BarChart data={wf}>
              <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis([num(d.totals.revenue)], i18n.language)} />
              <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} cursor={false} />
              <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
              <Bar dataKey="value" stackId="w" name={t('studio.amount')} radius={[4, 4, 0, 0]}>
                {wf.map((s) => <Cell key={s.key} fill={s.key === 'revenue' ? 'var(--color-info)' : s.key === 'margin' ? (num(d.totals.margin) >= 0 ? 'var(--color-success)' : 'var(--color-danger)') : 'var(--color-warning)'} />)}
              </Bar>
            </BarChart>
          </ChartBox>
        </div>
        <p className="mt-2 text-sm text-muted">{t('studio.wf.sub', { pct: d.totals.margin_pct == null ? '—' : f.pct(d.totals.margin_pct) })}</p>
      </Section>
      <Section title={t('studio.par.title')} actions={<div className="flex items-center gap-2">
        {(['clients', 'products'] as const).map((k) => <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)} className={`rounded-md border px-2 py-1 text-sm ${by === k ? 'border-accent text-accent' : 'border-line text-muted'}`}>{t(`studio.par.${k}`)}</button>)}
        <ExportBtn target={parRef} name={`studio-pareto-${by}`} /></div>}>
        <div ref={parRef}>
          <ChartBox label={t('studio.par.title')} empty={par.length === 0} height="h-72">
            <ComposedChart data={par.map((r) => ({ ...r, revenue: num(r.revenue) }))}>
              <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="nom" tick={axisTick} tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => (v.length > 10 ? `${v.slice(0, 9)}…` : v)} />
              <YAxis yAxisId="a" tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(par.map((r) => num(r.revenue)), i18n.language)} />
              <YAxis yAxisId="b" orientation="right" domain={[0, 100]} tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v}%`} width={44} />
              <Tooltip contentStyle={tipStyle} formatter={(v, n) => (n === t('studio.par.cum') ? `${v} %` : f.m(v))} />
              <Bar yAxisId="a" dataKey="revenue" name={t('ana.revenue')} fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
              <Line yAxisId="b" dataKey="cum_pct" name={t('studio.par.cum')} stroke="var(--color-danger)" strokeWidth={2} dot={{ r: 3 }} />
            </ComposedChart>
          </ChartBox>
        </div>
        <p className="mt-2 text-sm text-muted">{t('studio.par.hint')}</p>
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
          <ChartBox label={t('studio.age.title')} empty={ageing.every((a) => a.amount === 0)}>
            <BarChart data={ageing}>
              <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} {...moneyAxis(ageing.map((a) => a.amount), i18n.language)} />
              <Tooltip contentStyle={tipStyle} formatter={(v) => f.m(v)} cursor={false} />
              <Bar dataKey="amount" name={t('studio.amount')} radius={[4, 4, 0, 0]}>{ageing.map((a, i) => <Cell key={a.bucket} fill={AGE_COLOR[i]} />)}</Bar>
            </BarChart>
          </ChartBox>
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

export function StudioPage() {
  const { t } = useT()
  const f = useFmt()
  const profit = useAna<Profit>('/studio/profit')
  const ops = useAna<Operations>('/studio/operations')
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.studio')} subtitle={t('studio.subtitle')} />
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
    </div>
  )
}
