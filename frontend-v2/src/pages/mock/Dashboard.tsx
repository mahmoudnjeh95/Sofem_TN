import { Link } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, CheckCheck, Clock, Factory, FileText, PackageMinus, type LucideIcon } from 'lucide-react'
import { useT } from '../../i18n'
import { money } from '../../lib/format'

type Tone = 'warning' | 'danger' | 'info'
const TONE: Record<Tone, string> = { warning: 'bg-warning-bg text-warning', danger: 'bg-danger-bg text-danger', info: 'bg-info-bg text-info' }

const TODO: { icon: LucideIcon; tone: Tone; n: number; key: string; to: string; amount?: number }[] = [
  { icon: AlertTriangle, tone: 'danger', n: 6, key: 'dash.overdueInvoices', to: '/sales/receivables', amount: 48250 },
  { icon: Factory, tone: 'danger', n: 2, key: 'dash.lateOrders', to: '/production/work-orders' },
  { icon: FileText, tone: 'warning', n: 7, key: 'dash.expiringQuotes', to: '/sales/quotes', amount: 31600 },
  { icon: PackageMinus, tone: 'warning', n: 11, key: 'dash.lowStock', to: '/stock/inventory' },
  { icon: CheckCheck, tone: 'info', n: 3, key: 'dash.pendingApprovals', to: '/approvals' },
]
const SALES = [
  { m: 'Juin', v: 92 }, { m: 'Juil', v: 118 }, { m: 'Août', v: 74 }, { m: 'Sept', v: 131 }, { m: 'Oct', v: 149 }, { m: 'Nov', v: 163 },
]
const ACTIVITY = [
  ['Facture FA-2026-0412 payée', 'Delta Mécanique SARL', '09:42'],
  ['OF-1187 terminé', 'Atelier usinage', '09:10'],
  ['Devis DV-0873 envoyé', 'Tunisie Câbles', '08:55'],
  ['Réception BR-0291 validée', 'Aciers du Sahel', 'Hier'],
]

export function Dashboard() {
  const { t, i18n } = useT()
  const today = new Date().toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })
  const kpis = [
    [t('dash.collected'), money(86400, 'TND', i18n.language, 0)],
    [t('dash.receivable'), money(212900, 'TND', i18n.language, 0)],
    [t('dash.production'), '14'],
    [t('dash.stockValue'), money(1348000, 'TND', i18n.language, 0)],
  ]
  return (
    <div className="mx-auto max-w-6xl">
      <p role="note" className="mb-4 rounded-md bg-warning-bg px-4 py-2 text-warning">{t('dash.sample')}</p>
      <p className="text-sm text-muted first-letter:uppercase">{today}</p>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">{t('dash.title')}</h1>

      <div className="grid items-start gap-6 lg:grid-cols-[1.25fr_1fr]">
        <section aria-labelledby="todo-h" className="rounded-xl border border-line bg-surface">
          <h2 id="todo-h" className="flex items-center gap-2 border-b border-line px-5 py-3 text-base font-semibold"><Clock size={16} aria-hidden /> {t('dash.todo')}</h2>
          <ul className="divide-y divide-line">
            {TODO.map(({ icon: I, tone, n, key, to, amount }) => (
              <li key={key} className="flex items-center gap-4 px-5 py-3">
                <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${TONE[tone]}`}><I size={18} aria-hidden /></span>
                <p className="min-w-0 flex-1"><span className="num text-lg font-semibold">{n}</span> {t(key)}
                  {amount && <span className="num block text-sm text-muted">{money(amount, 'TND', i18n.language, 0)}</span>}
                </p>
                <Link to={to} className="rounded-md border border-line px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent">{t('dash.open')}</Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-6">
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line">
            {kpis.map(([label, value]) => (
              <div key={label} className="bg-surface p-4">
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="num mt-1 text-xl font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <section className="rounded-xl border border-line bg-surface p-4">
            <h2 className="mb-2 text-base font-semibold">{t('dash.sales')}</h2>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={150}>
                <AreaChart data={SALES} margin={{ left: -16, right: 4, top: 4 }}>
                  <defs>
                    <linearGradient id="sales" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--c-accent)" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="var(--c-accent)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--c-border)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="m" tick={{ fill: 'var(--c-muted)', fontSize: 12 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fill: 'var(--c-muted)', fontSize: 12 }} tickLine={false} axisLine={false} unit="k" />
                  <Tooltip contentStyle={{ background: 'var(--c-surface-2)', border: '1px solid var(--c-border)', color: 'var(--c-text)', borderRadius: 8 }} />
                  <Area isAnimationActive={false} type="monotone" dataKey="v" stroke="var(--c-accent)" strokeWidth={2} fill="url(#sales)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      </div>

      <section className="mt-6 rounded-xl border border-line bg-surface">
        <h2 className="border-b border-line px-5 py-3 text-base font-semibold">{t('dash.activity')}</h2>
        <ul className="divide-y divide-line">
          {ACTIVITY.map(([what, who, when]) => (
            <li key={what} className="flex items-baseline justify-between gap-4 px-5 py-2.5">
              <span>{what} <span className="text-muted">· {who}</span></span>
              <span className="num shrink-0 text-sm text-muted">{when}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
