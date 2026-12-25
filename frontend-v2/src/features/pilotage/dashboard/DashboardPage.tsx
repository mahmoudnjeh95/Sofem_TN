import { SetupCard } from './SetupCard'
import { BackupLine } from './BackupLine'
import { axisX, axisY, moneyAxis } from '../../../lib/chartScale'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from 'recharts'
import { AlertTriangle, CheckCheck, CheckCircle2, ChevronRight, Clock, Factory, FileText, Receipt, RefreshCw, Boxes, PackagePlus, type LucideIcon } from 'lucide-react'
import { Stat, StatGrid } from '../../../components/Stat'
import { useBadgeCounts } from '../../../app/useNavBadges'
import { canOpen, visibleGroups } from '../../../app/nav'
import type { Devis } from '../../devis/devisApi'
import { prefersReducedMotion } from '../../../lib/motion'
import { useAuth } from '../../../auth/authContext'
import { mayCall } from '../../../auth/roles'
import { ChartCaption } from '../../../components/ChartCaption'
import { useT } from '../../../i18n'
import { QueryError } from '../../../components/QueryState'
import { api } from '../../../lib/api'
import { capFirst, money, fmtDate, dateLocale } from '../../../lib/format'
import { addDays, isoToday } from '../../../lib/dates'
import type { CreanceSummary } from '../../creances/creancesApi'

type Dash = { ordres_actifs: number; urgents: number; taux_completion: number; alertes_stock: number; en_retard: number; graphique: { mois: string; total: number | string }[]; a_approuver?: number; a_surveiller?: Watch[] }
type Watch = { id: number; numero: string; produit_nom?: string | null; client_nom?: string | null; date_echeance?: string | null; retard: boolean; urgent: boolean }
type Mat = { id: number; nom: string; unite?: string; stock_actuel: number | string; stock_minimum: number | string; alerte?: boolean }
type Q = { isLoading: boolean; error: unknown; refetch: () => unknown }
type Echeance = { date: string; code: string; libelle: string; statut: 'A_VENIR' | 'EN_RETARD' | 'FAITE' | 'PASSEE'; montant?: number; estime?: boolean; lien?: string; periode?: string; paye?: boolean }
type Fin = { ca_mois: number; ca_mois_prec: number; ca_annee: number; avoirs_mois?: number; nb_avoirs_mois?: number; encaisse_mois: number; tresorerie: number | null }

const FINANCE = ['ADMIN', 'MANAGER', 'FINANCE']
const STOCK = [...FINANCE, 'CHEF_ATELIER', 'WAREHOUSE_MANAGER', 'QUALITY_MANAGER']
const AXIS = { fill: 'var(--color-muted)', fontSize: 12 }
const TIP = { background: 'var(--color-surface-2)', border: '1px solid var(--color-line)', color: 'var(--color-fg)', borderRadius: 8 }
const num = (v: unknown) => Number(v) || 0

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

/** A link, or plain text when the reader may not open the page. */
const MaybeLink = ({ to, className, children }: { to?: string; className: string; children: ReactNode }) =>
  (to ? <Link to={to} className={`${className} hover:text-accent`}>{children}</Link> : <span className={className}>{children}</span>)

const hourInTunis = (now: number) => Number(new Date(now).toLocaleString('en-GB', { timeZone: 'Africa/Tunis', hour: '2-digit', hour12: false })) % 24

/** Greeting banner: who is signed in, today's date (Tunis), when the figures were last refreshed. */
function Greeting({ name, updatedAt, refreshing, onRefresh }: { name: string; updatedAt: number; refreshing: boolean; onRefresh: () => void }) {
  const { t, i18n } = useT()
  // The clock lives in state (ticked every 15 s) so rendering stays pure.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(id) }, [])
  const h = hourInTunis(now)
  const key = h < 12 ? 'greeting.morning' : h < 18 ? 'greeting.afternoon' : 'greeting.evening'
  const locale = dateLocale(i18n.language)
  const date = new Date(now).toLocaleDateString(locale, { timeZone: 'Africa/Tunis', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const mins = updatedAt ? Math.max(0, Math.floor((now - updatedAt) / 60_000)) : null
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 anim-fade-up">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{name ? t(key, { name }) : t('home.title')}</h1>
        <p className="mt-0.5 text-muted">{capFirst(date)} · {t('greeting.subtitle')}</p>
      </div>
      <button type="button" onClick={onRefresh} className="inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-fg">
        <RefreshCw size={14} aria-hidden className={refreshing ? 'animate-spin' : ''} />
        {mins === null ? t('home.refresh') : mins < 1 ? t('home.updatedNow') : t('home.updatedAgo', { n: mins })}
      </button>
    </header>
  )
}

type Todo = { id: string; page: string; icon: LucideIcon; n: number; to: string; tone: 'danger' | 'warning' | 'info' }
const TODO_TONE = { danger: 'bg-danger-bg text-danger', warning: 'bg-warning-bg text-warning', info: 'bg-info-bg text-info' }
const SALES = ['ADMIN', 'MANAGER', 'FINANCE']
const APPROVERS = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER']

/**
 * "To do" list: what needs someone today, most pressing first. Each line links to the page where it gets done.
 * Uses the menu badge counts (no extra request) plus quotes about to expire; lines for pages the role cannot open are left out.
 */
function TodoCard({ role, today, drafts }: { role: string; today: string; drafts: number }) {
  const { t } = useT()
  const c = useBadgeCounts(role)
  const canSales = SALES.includes(role)
  // Only the sent quotes, soonest expiry first: the ones expiring this week are always at the top of the first rows.
  const quotes = useQuery({ queryKey: ['devis', 'expiring'], queryFn: () => api<Devis[]>('/api/devis', { params: { statut: 'ENVOYE', sort: 'validite', dir: 'asc', limit: 200 } }), enabled: canSales, retry: false })
  const in7 = addDays(today, 7)
  const expiring = (quotes.data ?? []).filter((d) => d.statut === 'ENVOYE' && d.date_validite && d.date_validite.slice(0, 10) >= today && d.date_validite.slice(0, 10) <= in7).length
  const pages = new Set(visibleGroups(role).flatMap((g) => g.items.flatMap((e) => [e.id, ...(e.tabs ?? []).map((x) => x.id)])))
  const items: Todo[] = ([
    { id: 'overdueInvoices', page: 'receivables', icon: Receipt, n: c.overdueInvoices, to: '/sales/receivables?late=1', tone: 'danger' },
    { id: 'lateWorkOrders', page: 'workOrders', icon: Factory, n: c.lateWorkOrders, to: '/production/work-orders?late=1', tone: 'danger' },
    { id: 'unapprovedWorkOrders', page: 'workOrders', icon: Factory, n: APPROVERS.includes(role) ? drafts : 0, to: '/production/work-orders?statut=DRAFT', tone: 'warning' },
    { id: 'approvals', page: 'approvals', icon: CheckCheck, n: c.approvals, to: '/approvals', tone: 'warning' },
    { id: 'lowStock', page: 'inventory', icon: Boxes, n: c.lowStock, to: '/stock/inventory', tone: 'warning' },
    { id: 'openNonConformities', page: 'nonConformities', icon: AlertTriangle, n: c.openNonConformities, to: '/production/non-conformities?open=1', tone: 'warning' },
    { id: 'productsToComplete', page: 'products', icon: PackagePlus, n: c.productsToComplete, to: '/stock/products?incomplete=1', tone: 'info' },
    { id: 'expiringQuotes', page: 'quotes', icon: Clock, n: expiring, to: '/sales/quotes?statut=ENVOYE', tone: 'info' },
    { id: 'draftInvoices', page: 'invoices', icon: FileText, n: c.draftInvoices, to: '/sales/invoices?statut=BROUILLON', tone: 'info' },
  ] satisfies Todo[]).filter((i) => i.n > 0 && pages.has(i.page))
  const total = items.reduce((a, i) => a + i.n, 0)
  return (
    <section aria-label={t('home.todo.title')} className="flex flex-col rounded-xl border border-line bg-surface">
      <h2 className="flex items-center justify-between border-b border-line px-5 py-3 text-base font-semibold">
        {t('home.todo.title')}
        {total > 0 && <span className="num min-w-6 rounded-full bg-accent px-2 text-center text-xs font-semibold text-on-accent">{total}</span>}
      </h2>
      {items.length === 0 ? (
        <p className="flex flex-1 items-center gap-3 px-5 py-6 text-muted"><CheckCircle2 size={22} className="shrink-0 text-success" aria-hidden />{t('home.todo.none')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li key={i.id}>
              <Link to={i.to} className="group flex items-center gap-3 px-5 py-2.5 hover:bg-surface-2">
                <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${TODO_TONE[i.tone]}`}><i.icon size={16} aria-hidden /></span>
                <span className="min-w-0 flex-1">{t(`home.todo.${i.id}`, { count: i.n })}</span>
                <span className="num font-semibold">{i.n}</span>
                <ChevronRight size={16} aria-hidden className="text-muted group-hover:text-accent" />
              </Link>
            </li>
          ))}
        </ul>
      )}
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
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dash>('/api/dashboard'), refetchInterval: REFRESH_MS, staleTime: 0 })
  const mats = useQuery({ queryKey: ['materiaux', 'dashboard'], queryFn: () => api<Mat[]>('/api/materiaux'), enabled: canStock })
  const fin = useQuery({ queryKey: ['dashboard', 'finance'], queryFn: () => api<Fin>('/api/dashboard/finance'), enabled: canFinance })
  const cre = useQuery({ queryKey: ['creances', 'summary'], queryFn: () => api<CreanceSummary>('/api/creances/summary'), enabled: canFinance })
  const cal = useQuery({ queryKey: ['tva', 'calendrier'], queryFn: () => api<{ echeances: Echeance[] }>('/api/tva/calendrier'), enabled: mayCall('taxCalendar', role) })
  const today = isoToday()
  const tnd = (n: number) => money(n, 'TND', lang)
  const animate = !prefersReducedMotion()

  // Everybody sees the figures; a link is only offered to the pages this role may open.
  const go = (to: string) => (canOpen(to.split('?')[0], role) ? to : undefined)
  // Chosen by the server over all the orders (late first, then urgent)
  const attention = dash.data?.a_surveiller ?? []
  const ratio = (m: Mat) => num(m.stock_actuel) / (num(m.stock_minimum) || 1)
  const lowMats = (mats.data ?? []).filter((m) => m.alerte ?? num(m.stock_actuel) < num(m.stock_minimum)).sort((a, b) => ratio(a) - ratio(b)).slice(0, 8)
  const d = dash.data
  const tot = cre.data?.totals
  const overdue = tot ? num(tot.j_1_30) + num(tot.j_31_60) + num(tot.j_61_90) + num(tot.j_90_plus) : 0
  const aging = tot ? (['non_echu', 'j_1_30', 'j_31_60', 'j_61_90', 'j_90_plus'] as const).map((k) => ({ label: t(`home.aging.${k}`), v: num(tot[k]) })) : []
  const ofSeries = (d?.graphique ?? []).map((g) => ({ mois: g.mois, total: num(g.total) }))

  const production = (
    <section aria-label={t('home.production')}>
      {dash.isLoading ? <div className="rounded-xl border border-line bg-surface"><Skeleton rows={2} /></div> : dash.error ? <QueryError error={dash.error} onRetry={() => dash.refetch()} /> : d && (
        <StatGrid cols={5} className="stagger">
          <Stat label={t('home.kpi.actifs')} value={num(d.ordres_actifs)} to={go('/production/work-orders')} />
          <Stat label={t('home.kpi.urgents')} value={num(d.urgents)} to={go('/production/work-orders?urgent=1')} tone="warning" />
          <Stat label={t('home.kpi.taux')} value={num(d.taux_completion)} format={(n) => `${Math.round(n * 10) / 10} %`} tone="success" />
          <Stat label={t('home.kpi.stock')} value={num(d.alertes_stock)} to={go('/stock/inventory')} tone="warning" />
          <Stat label={t('home.kpi.retard')} value={num(d.en_retard)} to={go('/production/work-orders?late=1')} tone="danger" />
        </StatGrid>
      )}
    </section>
  )

  return (
    <div className="max-w-7xl space-y-6">
      <Greeting name={session?.prenom || session?.nom || ''} updatedAt={dash.dataUpdatedAt} refreshing={dash.isFetching}
        onRefresh={() => { void dash.refetch(); if (canFinance) { void fin.refetch(); void cre.refetch(); void cal.refetch() } if (canStock) void mats.refetch() }} />

      {role === 'ADMIN' && <BackupLine onlyLate />}
      {role === 'ADMIN' && <SetupCard />}

      <div className="grid items-start gap-6 xl:grid-cols-3">
        <TodoCard role={role} today={today} drafts={num(dash.data?.a_approuver)} />

        <div className="space-y-6 xl:col-span-2">
          {!canFinance && production}
          {canFinance && (
            <section aria-label={t('home.money')}>
              {fin.isLoading ? <div className="rounded-xl border border-line bg-surface"><Skeleton rows={1} /></div> : fin.error ? <QueryError error={fin.error} onRetry={() => fin.refetch()} /> : fin.data && (
                <StatGrid className="stagger">
                  <Stat label={t('home.kpi.caMois')} value={num(fin.data.ca_mois)} format={tnd} to="/sales/invoices"
                    trend={num(fin.data.ca_mois_prec) > 0 ? ((num(fin.data.ca_mois) - num(fin.data.ca_mois_prec)) / num(fin.data.ca_mois_prec)) * 100 : null} trendLabel={t('home.kpi.vsLastMonth')}
                    hint={num(fin.data.nb_avoirs_mois) > 0 ? t('home.kpi.avoirsDeduits', { n: num(fin.data.nb_avoirs_mois), m: tnd(num(fin.data.avoirs_mois)) }) : undefined} />
                  <Stat label={t('home.kpi.caPrec')} value={num(fin.data.ca_mois_prec)} format={tnd} />
                  <Stat label={t('home.kpi.encaisse')} value={num(fin.data.encaisse_mois)} format={tnd} to="/sales/collections" />
                  <Stat label={t('home.kpi.tresorerie')} value={fin.data.tresorerie == null ? null : num(fin.data.tresorerie)} format={tnd} to="/finance/accounts" tone={fin.data.tresorerie != null && fin.data.tresorerie < 0 ? 'danger' : undefined} />
                </StatGrid>
              )}
            </section>
          )}

        </div>
      </div>
      {canFinance && production}

      <div className="stagger grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Card title={t('home.attention.of')} to={go('/production/work-orders')} q={dash}>
          {attention.length === 0 ? <p className="p-5 text-muted">{t('home.attention.none')}</p> : (
            <ul className="divide-y divide-line">
              {attention.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5">
                  <MaybeLink to={go(`/production/work-orders/${o.id}`)} className="min-w-0 flex-1">
                    <span className="num font-medium">{o.numero}</span> <span className="text-muted">{o.produit_nom ?? ''}{o.client_nom ? ` · ${o.client_nom}` : ''}</span>
                    {o.date_echeance && <span className="block text-sm text-muted">{t('home.attention.due', { date: fmtDate(o.date_echeance) })}</span>}
                  </MaybeLink>
                  {o.retard && <span className="rounded-md bg-danger-bg px-2 py-0.5 text-sm font-medium text-danger">{t('home.attention.late')}</span>}
                  {o.urgent && <span className="rounded-md bg-warning-bg px-2 py-0.5 text-sm font-medium text-warning">{t('home.attention.urgent')}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {canStock && (
          <Card title={t('home.stock.title')} to={go('/stock/inventory')} q={mats}>
            {lowMats.length === 0 ? <p className="p-5 text-muted">{t('home.stock.none')}</p> : (
              <ul className="divide-y divide-line">
                {lowMats.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                    <MaybeLink to={go(`/stock/materials?m=${m.id}`)} className="min-w-0 flex-1 truncate">{m.nom}</MaybeLink>
                    <bdi dir="ltr" className="num shrink-0 text-sm text-danger">{t('home.stock.level', { actuel: num(m.stock_actuel), min: num(m.stock_minimum), unite: m.unite ?? '' })}</bdi>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        <Card title={t('home.chart.ofs')} q={dash} rows={4}>
          {ofSeries.length === 0 ? <p className="p-5 text-muted">{t('home.chart.empty')}</p> : (
            <div className="px-4 pt-4"><div className="h-64" dir="ltr" role="img" aria-label={t('home.chart.ofs')}>
              <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={150}>
                <BarChart data={ofSeries} margin={{ left: 0, right: 4, top: 4 }}>
                  <CartesianGrid stroke="var(--color-line)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="mois" tick={AXIS} tickLine={false} axisLine={false} {...axisX(t('chart.ax.month'))} />
                  <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} {...axisY(t('chart.ax.ofs'), 72)} />
                  <Tooltip contentStyle={TIP} cursor={{ fill: 'var(--color-surface-3)' }} />
                  <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-fg)' }} />
                  <Bar isAnimationActive={animate} dataKey="total" name={t('home.chart.ofsSeries')} fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div><ChartCaption>{t('chart.read.dash.of')}</ChartCaption></div>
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
                      <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${e.paye === false ? 'bg-warning-bg text-warning' : pill[e.statut]}`}>{t(e.paye === false ? 'home.tax.toPay' : `home.tax.${e.statut}`)}</span>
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
                  <Stat label={t('home.kpi.du')} value={num(tot.total_du)} format={tnd} />
                  <Stat label={t('home.kpi.echu')} value={overdue} format={tnd} tone="danger" />
                </dl>
                <div className="px-4 pt-4"><div className="h-60" dir="ltr" role="img" aria-label={t('home.aging')}>
                  <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={150}>
                    <BarChart data={aging} margin={{ left: 0, right: 4, top: 4 }}>
                      <CartesianGrid stroke="var(--color-line)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} {...axisX(t('chart.ax.age'))} />
                      <YAxis tick={AXIS} tickLine={false} axisLine={false} {...moneyAxis(aging.map((a) => a.v), lang)} {...axisY(t('chart.ax.amount'), 96)} />
                      <Tooltip contentStyle={TIP} cursor={{ fill: 'var(--color-surface-3)' }} formatter={(v) => money(num(v), 'TND', lang)} />
                      <Legend wrapperStyle={{ fontSize: 12, color: 'var(--color-fg)' }} />
                      <Bar isAnimationActive={animate} dataKey="v" name={t('home.kpi.du')} fill="var(--color-warning)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div><ChartCaption>{t('chart.read.dash.aging')}</ChartCaption></div>
                <h3 className="border-t border-line px-5 pt-3 text-sm font-semibold text-muted">{t('home.topDebtors')}</h3>
                <ul className="divide-y divide-line">
                  {(cre.data?.clients ?? []).slice(0, 5).map((c) => (
                    <li key={c.client_id} className="flex items-center justify-between gap-3 px-5 py-2">
                      <Link to={`/sales/receivables?client=${c.client_id}`} className="min-w-0 flex-1 truncate hover:text-accent">{c.client_nom}</Link>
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
