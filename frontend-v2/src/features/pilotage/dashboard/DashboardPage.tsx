import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { RefreshCw } from 'lucide-react'
import { Gear } from '../../../components/brand/Gear'
import { CountUp } from '../../../components/CountUp'
import { prefersReducedMotion } from '../../../lib/motion'
import { useAuth } from '../../../auth/authContext'
import { useT } from '../../../i18n'
import { QueryError } from '../../../components/QueryState'
import { api } from '../../../lib/api'
import { capFirst, money, fmtDate } from '../../../lib/format'
import { isoToday } from '../../../lib/dates'
import type { CreanceSummary } from '../../creances/creancesApi'

type Dash = { ordres_actifs: number; urgents: number; taux_completion: number; alertes_stock: number; en_retard: number; graphique: { mois: string; total: number | string }[] }
type OF = { id: number; numero: string; statut: string; priorite?: string | null; produit_nom?: string | null; client_nom?: string | null; date_echeance?: string | null }
type Mat = { id: number; nom: string; unite?: string; stock_actuel: number | string; stock_minimum: number | string; alerte?: boolean }
type Q = { isLoading: boolean; error: unknown; refetch: () => unknown }
type Echeance = { date: string; code: string; libelle: string; statut: 'A_VENIR' | 'EN_RETARD' | 'FAITE' | 'PASSEE'; montant?: number; estime?: boolean; lien?: string; periode?: string }
type Fin = { ca_mois: number; ca_mois_prec: number; ca_annee: number; encaisse_mois: number; tresorerie: number | null }

const FINANCE = ['ADMIN', 'MANAGER', 'FINANCE']
const STOCK = [...FINANCE, 'CHEF_ATELIER', 'WAREHOUSE_MANAGER', 'QUALITY_MANAGER']
const AXIS = { fill: 'var(--color-muted)', fontSize: 12 }
const TIP = { background: 'var(--color-surface-2)', border: '1px solid var(--color-line)', color: 'var(--color-fg)', borderRadius: 8 }
const num = (v: unknown) => Number(v) || 0
const TONE = { danger: 'text-danger', warning: 'text-warning' }

const Skeleton = ({ rows = 3 }: { rows?: number }) => (
  <div aria-busy="true" data-testid="skeleton" className="space-y-2 p-4">
    {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-5" style={{ width: `${92 - ((i * 17) % 30)}%` }} />)}
  </div>
)
const REFRESH_MS = 60_000

function Card({ title, to, q, rows, children }: { title: string; to?: string; q: Q; rows?: number; children: ReactNode }) {
  const { t } = useT()
  return (
    <section className="lift rounded-xl border border-line bg-surface">
      <h2 className="flex items-center justify-between border-b border-line px-5 py-3 text-base font-semibold">
        {title}
        {to && <Link to={to} className="text-sm font-medium text-accent hover:underline">{t('home.seeAll')}</Link>}
      </h2>
      {q.isLoading ? <Skeleton rows={rows} /> : q.error ? <QueryError error={q.error} onRetry={() => q.refetch()} /> : children}
    </section>
  )
}

/** KPI tile. Numeric values count up; `format` turns the animated number into text. */
function Kpi({ label, value, format, to, tone }: { label: string; value: number | null; format?: (n: number) => string; to?: string; tone?: keyof typeof TONE }) {
  const body = (
    <>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={`num mt-1 text-2xl font-semibold ${tone ? TONE[tone] : ''}`}>{value == null ? '—' : <CountUp value={value} format={format} />}</dd>
    </>
  )
  return <div className="bg-surface p-4 transition-colors hover:bg-surface-2">{to ? <Link to={to} className="block hover:text-accent">{body}</Link> : body}</div>
}

const hourInTunis = (now: number) => Number(new Date(now).toLocaleString('en-GB', { timeZone: 'Africa/Tunis', hour: '2-digit', hour12: false })) % 24

/** Greeting banner: who is signed in, today's date (Tunis), when the figures were last refreshed. */
function Greeting({ name, updatedAt, refreshing, onRefresh }: { name: string; updatedAt: number; refreshing: boolean; onRefresh: () => void }) {
  const { t, i18n } = useT()
  // The clock lives in state (ticked every 15 s) so rendering stays pure.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(id) }, [])
  const h = hourInTunis(now)
  const key = h < 12 ? 'greeting.morning' : h < 18 ? 'greeting.afternoon' : 'greeting.evening'
  const locale = i18n.language === 'en' ? 'en-GB' : 'fr-FR'
  const date = new Date(now).toLocaleDateString(locale, { timeZone: 'Africa/Tunis', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const mins = updatedAt ? Math.max(0, Math.floor((now - updatedAt) / 60_000)) : null
  return (
    <section className="relative overflow-hidden rounded-xl border border-line bg-gradient-to-r from-accent-bg via-surface to-surface px-6 py-5 anim-fade-up">
      <Gear size={160} teeth={14} speed={40} className="pointer-events-none absolute -top-10 -right-8 text-accent/15" />
      <div className="relative flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{name ? t(key, { name }) : t('home.title')}</h1>
          <p className="mt-1 text-muted">{capFirst(date)} · {t('greeting.subtitle')}</p>
        </div>
        <button type="button" onClick={onRefresh} className="inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-fg">
          <RefreshCw size={14} aria-hidden className={refreshing ? 'animate-spin' : ''} />
          {mins === null ? t('home.refresh') : mins < 1 ? t('home.updatedNow') : t('home.updatedAgo', { n: mins })}
        </button>
      </div>
    </section>
  )
}

export function DashboardPage() {
  const { t, i18n } = useT()
  const { session } = useAuth()
  const role = session?.role ?? ''
  const lang = i18n.language
  const canFinance = FINANCE.includes(role)
  const canStock = STOCK.includes(role)
  // The dashboard stays live: figures refresh every minute while the page is open.
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dash>('/api/dashboard'), refetchInterval: REFRESH_MS })
  const ofs = useQuery({ queryKey: ['of', 'dashboard'], queryFn: () => api<OF[]>('/api/of?limit=100'), refetchInterval: REFRESH_MS })
  const mats = useQuery({ queryKey: ['materiaux', 'dashboard'], queryFn: () => api<Mat[]>('/api/materiaux'), enabled: canStock })
  const fin = useQuery({ queryKey: ['dashboard', 'finance'], queryFn: () => api<Fin>('/api/dashboard/finance'), enabled: canFinance })
  const cre = useQuery({ queryKey: ['creances', 'summary'], queryFn: () => api<CreanceSummary>('/api/creances/summary'), enabled: canFinance })
  const cal = useQuery({ queryKey: ['tva', 'calendrier'], queryFn: () => api<{ echeances: Echeance[] }>('/api/tva/calendrier'), enabled: canFinance })
  const today = isoToday()
  const tnd = (n: number) => money(n, 'TND', lang)
  const animate = !prefersReducedMotion()

  const attention = (ofs.data ?? [])
    .filter((o) => !['COMPLETED', 'CANCELLED'].includes(o.statut))
    .map((o) => ({ o, late: !!o.date_echeance && o.date_echeance.slice(0, 10) < today, urgent: o.priorite === 'URGENT' }))
    .filter((x) => x.late || x.urgent)
    .sort((a, b) => Number(b.late) - Number(a.late) || (a.o.date_echeance ?? '9').localeCompare(b.o.date_echeance ?? '9'))
    .slice(0, 8)
  const ratio = (m: Mat) => num(m.stock_actuel) / (num(m.stock_minimum) || 1)
  const lowMats = (mats.data ?? []).filter((m) => m.alerte ?? num(m.stock_actuel) < num(m.stock_minimum)).sort((a, b) => ratio(a) - ratio(b)).slice(0, 8)
  const d = dash.data
  const tot = cre.data?.totals
  const overdue = tot ? num(tot.j_1_30) + num(tot.j_31_60) + num(tot.j_61_90) + num(tot.j_90_plus) : 0
  const aging = tot ? (['non_echu', 'j_1_30', 'j_31_60', 'j_61_90', 'j_90_plus'] as const).map((k) => ({ label: t(`home.aging.${k}`), v: num(tot[k]) })) : []
  const ofSeries = (d?.graphique ?? []).map((g) => ({ mois: g.mois, total: num(g.total) }))

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Greeting name={session?.prenom || session?.nom || ''} updatedAt={dash.dataUpdatedAt} refreshing={dash.isFetching || ofs.isFetching}
        onRefresh={() => { void dash.refetch(); void ofs.refetch(); if (canFinance) { void fin.refetch(); void cre.refetch(); void cal.refetch() } if (canStock) void mats.refetch() }} />

      {canFinance && (
        <section aria-label={t('home.money')} className="rounded-xl border border-line bg-surface">
          {fin.isLoading ? <Skeleton rows={1} /> : fin.error ? <QueryError error={fin.error} onRetry={() => fin.refetch()} /> : fin.data && (
            <dl className="stagger grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-line md:grid-cols-4">
              <Kpi label={t('home.kpi.caMois')} value={num(fin.data.ca_mois)} format={tnd} to="/sales/invoices" />
              <Kpi label={t('home.kpi.caPrec')} value={num(fin.data.ca_mois_prec)} format={tnd} />
              <Kpi label={t('home.kpi.encaisse')} value={num(fin.data.encaisse_mois)} format={tnd} to="/sales/collections" />
              <Kpi label={t('home.kpi.tresorerie')} value={fin.data.tresorerie == null ? null : num(fin.data.tresorerie)} format={tnd} to="/finance/accounts" tone={fin.data.tresorerie != null && fin.data.tresorerie < 0 ? 'danger' : undefined} />
            </dl>
          )}
        </section>
      )}

      <section className="rounded-xl border border-line bg-surface">
        {dash.isLoading ? <Skeleton rows={2} /> : dash.error ? <QueryError error={dash.error} onRetry={() => dash.refetch()} /> : d && (
          <>
            <dl className="stagger grid grid-cols-2 gap-px overflow-hidden rounded-t-xl bg-line md:grid-cols-5">
              <Kpi label={t('home.kpi.actifs')} value={num(d.ordres_actifs)} to="/production/work-orders" />
              <Kpi label={t('home.kpi.urgents')} value={num(d.urgents)} to="/production/work-orders" tone={d.urgents ? 'warning' : undefined} />
              <Kpi label={t('home.kpi.taux')} value={num(d.taux_completion)} format={(n) => `${Math.round(n * 10) / 10} %`} />
              <Kpi label={t('home.kpi.stock')} value={num(d.alertes_stock)} to="/stock/inventory" tone={d.alertes_stock ? 'warning' : undefined} />
              <Kpi label={t('home.kpi.retard')} value={num(d.en_retard)} to="/production/work-orders" tone={d.en_retard ? 'danger' : undefined} />
            </dl>
            <div className="border-t border-line px-4 py-2.5" aria-hidden>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                <div key={num(d.taux_completion)} className="bar-grow h-full rounded-full bg-gradient-to-r from-accent to-success" style={{ width: `${Math.max(0, Math.min(100, num(d.taux_completion)))}%` }} />
              </div>
            </div>
          </>
        )}
      </section>

      <div className="stagger grid items-start gap-6 lg:grid-cols-2">
        <Card title={t('home.attention.of')} to="/production/work-orders" q={ofs}>
          {attention.length === 0 ? <p className="p-5 text-muted">{t('home.attention.none')}</p> : (
            <ul className="divide-y divide-line">
              {attention.map(({ o, late, urgent }) => (
                <li key={o.id} className="flex items-center gap-3 px-5 py-2.5">
                  <Link to={`/production/work-orders/${o.id}`} className="min-w-0 flex-1 hover:text-accent">
                    <span className="num font-medium">{o.numero}</span> <span className="text-muted">{o.produit_nom ?? ''}{o.client_nom ? ` · ${o.client_nom}` : ''}</span>
                    {o.date_echeance && <span className="block text-sm text-muted">{t('home.attention.due', { date: fmtDate(o.date_echeance) })}</span>}
                  </Link>
                  {late && <span className="rounded-md bg-danger-bg px-2 py-0.5 text-sm font-medium text-danger">{t('home.attention.late')}</span>}
                  {urgent && <span className="rounded-md bg-warning-bg px-2 py-0.5 text-sm font-medium text-warning">{t('home.attention.urgent')}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {canStock && (
          <Card title={t('home.stock.title')} to="/stock/inventory" q={mats}>
            {lowMats.length === 0 ? <p className="p-5 text-muted">{t('home.stock.none')}</p> : (
              <ul className="divide-y divide-line">
                {lowMats.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                    <Link to="/stock/inventory" className="min-w-0 flex-1 truncate hover:text-accent">{m.nom}</Link>
                    <span className="num shrink-0 text-sm text-danger">{t('home.stock.level', { actuel: num(m.stock_actuel), min: num(m.stock_minimum), unite: m.unite ?? '' })}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        <Card title={t('home.chart.ofs')} q={dash} rows={4}>
          {ofSeries.length === 0 ? <p className="p-5 text-muted">{t('home.chart.empty')}</p> : (
            <div className="h-56 p-4" role="img" aria-label={t('home.chart.ofs')}>
              <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={150}>
                <BarChart data={ofSeries} margin={{ left: -16, right: 4, top: 4 }}>
                  <CartesianGrid stroke="var(--color-line)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="mois" tick={AXIS} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={TIP} cursor={{ fill: 'var(--color-surface-3)' }} />
                  <Bar isAnimationActive={animate} dataKey="total" name={t('home.chart.ofsSeries')} fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {canFinance && (
          <Card title={t('home.taxCalendar')} to="/finance/vat" q={cal} rows={4}>
            {(() => {
              const items = (cal.data?.echeances ?? []).filter((e) => e.statut !== 'PASSEE').slice(0, 7)
              if (items.length === 0) return <p className="p-5 text-muted">{t('home.taxNone')}</p>
              const pill = { A_VENIR: 'bg-surface-2 text-muted', EN_RETARD: 'bg-danger-bg text-danger', FAITE: 'bg-success-bg text-success', PASSEE: 'bg-surface-2 text-muted' }
              return (
                <ul className="divide-y divide-line" data-testid="tax-calendar">
                  {items.map((e) => (
                    <li key={`${e.code}-${e.date}`} className="flex items-center gap-3 px-5 py-2.5">
                      <span className="num w-24 shrink-0 text-sm">{fmtDate(e.date)}</span>
                      {e.lien ? <Link to={e.lien} className="min-w-0 flex-1 hover:text-accent">{e.libelle}</Link> : <span className="min-w-0 flex-1">{e.libelle}</span>}
                      {e.montant != null && e.montant > 0 && <span className="num shrink-0 text-sm">{tnd(e.montant)}{e.estime ? '*' : ''}</span>}
                      <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${pill[e.statut]}`}>{t(`home.tax.${e.statut}`)}</span>
                    </li>
                  ))}
                </ul>
              )
            })()}
          </Card>
        )}

        {canFinance && (
          <Card title={t('home.aging')} to="/sales/receivables" q={cre} rows={4}>
            {!tot || num(tot.total_du) === 0 ? <p className="p-5 text-muted">{t('home.noReceivables')}</p> : (
              <>
                <dl className="grid grid-cols-2 gap-px border-b border-line bg-line">
                  <Kpi label={t('home.kpi.du')} value={num(tot.total_du)} format={tnd} />
                  <Kpi label={t('home.kpi.echu')} value={overdue} format={tnd} tone={overdue ? 'danger' : undefined} />
                </dl>
                <div className="h-48 p-4" role="img" aria-label={t('home.aging')}>
                  <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={150}>
                    <BarChart data={aging} margin={{ left: -8, right: 4, top: 4 }}>
                      <CartesianGrid stroke="var(--color-line)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
                      <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                      <Tooltip contentStyle={TIP} cursor={{ fill: 'var(--color-surface-3)' }} formatter={(v) => money(num(v), 'TND', lang)} />
                      <Bar isAnimationActive={animate} dataKey="v" name={t('home.kpi.du')} fill="var(--color-warning)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <h3 className="border-t border-line px-5 pt-3 text-sm font-semibold text-muted">{t('home.topDebtors')}</h3>
                <ul className="divide-y divide-line">
                  {(cre.data?.clients ?? []).slice(0, 5).map((c) => (
                    <li key={c.client_id} className="flex items-center justify-between gap-3 px-5 py-2">
                      <Link to="/sales/receivables" className="min-w-0 flex-1 truncate hover:text-accent">{c.client_nom}</Link>
                      <span className="num shrink-0">{money(num(c.total_du), 'TND', lang)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        )}
      </div>
    </div>
  )
}
