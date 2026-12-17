import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { mayCall } from '../../../auth/roles'
import { fmtDate, money } from '../../../lib/format'

type Me = { id?: number; sub?: string; role: string; nom: string; prenom: string; operateur_id?: number | string | null; mfa_verified?: boolean; auth_method?: string }
type Notif = { type: string; level: string; doc_id?: number; title: string; detail?: string }
type Notifs = { total: number; items: Notif[]; refreshed_at?: string }
type Kpis = { mes_ofs_actifs: number; ofs_termines: number; etapes_en_cours: number; performance: number }
type Task = { id: number; numero: string; product: string; due_at?: string; priority?: string; progress: string; progress_pct: number; status: string }
type Timeline = { urgent: Task[]; today: Task[]; this_week: Task[] }
type OpAlert = { type: string; severity: string; message: string; task_numero?: string }
type Approval = { id: number; document_type: string; document_numero?: string; action?: string; amount?: number; statut: string; requested_by?: number; requested_by_nom?: string; created_at?: string }

const READ_KEY = 'me.readNotifs'

function notifLink(n: Notif): string {
  switch (n.type) {
    case 'retard': case 'soon': case 'urgent': return n.doc_id ? `/production/work-orders/${n.doc_id}` : '/production/work-orders'
    case 'stock': return '/stock/materials'
    case 'da': return '/purchasing/requests'
    case 'bc': return '/purchasing/orders'
    case 'br': return '/purchasing/receipts'
    case 'nc': return '/production/non-conformities'
    case 'maintenance': return '/production/maintenance'
    case 'atelier': return '/monitor'
    default: return '/'
  }
}
const nKey = (n: Notif) => `${n.type}:${n.doc_id ?? ''}:${n.title}`
const loadRead = (): string[] => { try { return JSON.parse(localStorage.getItem(READ_KEY) ?? '[]') } catch { return [] } }
const saveRead = (v: string[]) => { try { localStorage.setItem(READ_KEY, JSON.stringify(v)) } catch { /* storage unavailable: read state stays in memory */ } }

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-xl border border-line bg-surface p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}
const Muted = ({ children }: { children: ReactNode }) => <p className="text-muted">{children}</p>
const linkCls = 'font-medium text-accent hover:underline'

export function MySpacePage() {
  const { t, i18n } = useT()
  // business time (Tunis), whatever the zone of the device or of the server's clock
  const fmt = (iso?: string) => fmtDate(iso, true)
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/api/auth/me') })
  const opId = me.data?.operateur_id ? Number(me.data.operateur_id) : null
  const opOk = !!opId && !!me.data && mayCall('operatorScreens', me.data.role)
  const canApprove = mayCall('approvals', me.data?.role)
  const canNotify = mayCall('notifications', me.data?.role)
  const notifs = useQuery({ queryKey: ['me', 'notifications'], enabled: canNotify, queryFn: () => api<Notifs>('/api/notifications') })
  const approvals = useQuery({ queryKey: ['me', 'approvals'], enabled: canApprove, queryFn: () => api<Approval[]>('/api/approvals?statut=PENDING') })
  const kpis = useQuery({ queryKey: ['me', 'kpis', opId], enabled: opOk, queryFn: () => api<Kpis>(`/api/dashboard/operator/${opId}`) })
  const tasks = useQuery({ queryKey: ['me', 'tasks', opId], enabled: opOk, queryFn: () => api<Timeline>(`/api/dashboard/operator/${opId}/tasks-timeline`) })
  const opAlerts = useQuery({ queryKey: ['me', 'alerts', opId], enabled: opOk, queryFn: () => api<{ alerts: OpAlert[] }>(`/api/dashboard/operator/${opId}/alerts`) })
  const [read, setRead] = useState<string[]>(loadRead)

  const items = useMemo(() => notifs.data?.items ?? [], [notifs.data])
  const unread = useMemo(() => items.filter((n) => !read.includes(nKey(n))), [items, read])
  const markRead = (keys: string[]) => { const next = Array.from(new Set([...read, ...keys])); setRead(next); saveRead(next) }

  // Same names as the Users page (usr.role.*), then the older me.role.* keys, then the code.
  const roleLabel = (r: string) => (i18n.exists(`usr.role.${r}`) ? t(`usr.role.${r}`) : i18n.exists(`me.role.${r}`) ? t(`me.role.${r}`) : r)
  const mine = (a: Approval) => me.data?.id != null && a.requested_by === me.data.id

  const taskGroups: [string, Task[]][] = [
    ['me.tasks.urgent', tasks.data?.urgent ?? []],
    ['me.tasks.today', tasks.data?.today ?? []],
    ['me.tasks.week', tasks.data?.this_week ?? []],
  ]
  const taskCount = taskGroups.reduce((s, [, l]) => s + l.length, 0)

  return (
    <div>
      <PageHeader title={t('me.title')} subtitle={t('me.subtitle')} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={t('me.profile')}>
          {me.isError ? <QueryError error={me.error} onRetry={() => me.refetch()} /> : !me.data ? <Muted>{t('common.loading')}</Muted> : (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
                <dt className="text-muted">{t('me.name')}</dt><dd className="font-medium">{`${me.data.prenom} ${me.data.nom}`.trim()}</dd>
                <dt className="text-muted">{t('me.role')}</dt><dd>{roleLabel(me.data.role)}</dd>
                <dt className="text-muted">{t('me.userId')}</dt><dd>{me.data.id ?? me.data.sub ?? '—'}</dd>
                <dt className="text-muted">{t('me.operatorId')}</dt><dd>{opId ?? t('me.none')}</dd>
                <dt className="text-muted">{t('me.auth')}</dt><dd>{me.data.auth_method === 'sso' ? t('me.auth.sso') : me.data.auth_method === 'pin' ? t('me.auth.pin') : t('me.auth.password')}</dd>
                <dt className="text-muted">{t('me.mfa')}</dt><dd>{me.data.mfa_verified ? t('me.mfa.on') : t('me.mfa.off')}</dd>
              </dl>
              <p className="mt-4 text-sm text-muted">{t('me.profileNote')}</p>
            </>
          )}
        </Section>

        {/* Notifications are office alerts (late orders, stock, invoices…): not for the shop floor. */}
        {canNotify && <Section
          title={t('me.notifs')}
          aside={!notifs.isError && (
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted">{t('me.notifs.unread', { count: unread.length })}</span>
              <button type="button" disabled={!unread.length} onClick={() => markRead(items.map(nKey))} className="rounded-md border border-line px-3 py-1.5 font-medium hover:border-accent disabled:opacity-50">{t('me.notifs.markAll')}</button>
            </div>
          )}
        >
          {notifs.isError ? <QueryError error={notifs.error} onRetry={() => notifs.refetch()} /> : !notifs.data ? <Muted>{t('common.loading')}</Muted> : !items.length ? <Muted>{t('me.notifs.empty')}</Muted> : (
            <>
              <ul className="divide-y divide-line">
                {items.map((n) => {
                  const k = nKey(n)
                  const isRead = read.includes(k)
                  return (
                    <li key={k} className={`flex flex-wrap items-start gap-x-3 gap-y-1 py-2 ${isRead ? 'opacity-60' : ''}`}>
                      <StatusBadge kind="me" value={n.level.toUpperCase()} />
                      <div className="min-w-0 flex-1 basis-48">
                        <Link to={notifLink(n)} onClick={() => markRead([k])} className={linkCls}>{n.title}</Link>
                        {n.detail && <p className="text-sm text-muted">{n.detail}</p>}
                      </div>
                      {!isRead && <button type="button" aria-label={`${t('me.notifs.markRead')} — ${n.title}`} onClick={() => markRead([k])} className="ml-auto text-sm text-muted hover:text-fg">{t('me.notifs.markRead')}</button>}
                    </li>
                  )
                })}
              </ul>
              <p className="mt-3 text-xs text-muted">{t('me.notifs.localNote')}{notifs.data.refreshed_at ? ` ${t('me.notifs.refreshed', { time: notifs.data.refreshed_at })}` : ''}</p>
            </>
          )}
        </Section>}

        <Section title={t('me.tasks')}>
          {me.isLoading ? <Muted>{t('common.loading')}</Muted> : !opId ? <Muted>{t('me.noOperator')}</Muted> : !opOk ? <Muted>{t('me.noOperatorRole')}</Muted> : (
            <div className="space-y-4">
              {kpis.data && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {([['me.kpi.active', kpis.data.mes_ofs_actifs], ['me.kpi.running', kpis.data.etapes_en_cours], ['me.kpi.done', kpis.data.ofs_termines], ['me.kpi.perf', `${String(kpis.data.performance).replace('.', ',')} %`]] as [string, string | number][]).map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-surface-2 p-3"><div className="text-xs text-muted">{t(k)}</div><div className="text-xl font-semibold">{v}</div></div>
                  ))}
                </div>
              )}
              {tasks.isError ? <QueryError error={tasks.error} onRetry={() => tasks.refetch()} /> : !tasks.data ? <Muted>{t('common.loading')}</Muted> : !taskCount ? <Muted>{t('me.tasks.empty')}</Muted> : (
                taskGroups.filter(([, l]) => l.length).map(([k, list]) => (
                  <div key={k}>
                    <h3 className="mb-1 font-medium">{t(k)}</h3>
                    <ul className="divide-y divide-line">
                      {list.map((tk) => (
                        <li key={tk.id} className="flex flex-wrap items-center gap-3 py-2">
                          <Link to={`/production/work-orders/${tk.id}`} className={linkCls}>{tk.numero} — {tk.product}</Link>
                          <StatusBadge kind="me" value={tk.priority} />
                          <StatusBadge kind="me" value={tk.status} />
                          <span className="text-sm text-muted">{t('me.tasks.due')} {fmt(tk.due_at)} · {t('me.tasks.progress')} {tk.progress} ({tk.progress_pct} %)</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>
          )}
        </Section>

        <Section title={t('me.alerts')}>
          {!opOk ? <Muted>{!opId && !me.isLoading ? t('me.noOperator') : t('common.loading')}</Muted> : opAlerts.isError ? <QueryError error={opAlerts.error} onRetry={() => opAlerts.refetch()} /> : !opAlerts.data ? <Muted>{t('common.loading')}</Muted> : !opAlerts.data.alerts.length ? <Muted>{t('me.alerts.empty')}</Muted> : (
            <ul className="divide-y divide-line">
              {opAlerts.data.alerts.map((a, i) => (
                <li key={i} className="flex items-start gap-3 py-2"><StatusBadge kind="me" value={a.severity} /><span>{a.message}</span></li>
              ))}
            </ul>
          )}
        </Section>

        {/* Approvals concern the roles that decide them (API_ROLES.approvals): others never see the block. */}
        {canApprove && <div className="lg:col-span-2">
          <Section
            title={t('me.appr')}
            aside={<Link to="/approvals" className="rounded-md border border-line px-3 py-1.5 font-medium text-accent hover:border-accent">{t('me.appr.open')}</Link>}
          >
            {approvals.isError ? <QueryError error={approvals.error} onRetry={() => approvals.refetch()} /> : !approvals.data ? <Muted>{t('common.loading')}</Muted> : !approvals.data.length ? <Muted>{t('me.appr.empty')}</Muted> : (
              <>
                <p className="mb-2 text-sm text-muted">{t('me.appr.count', { count: approvals.data.length })}</p>
                <ul className="divide-y divide-line">
                  {approvals.data.slice(0, 8).map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-3 py-2">
                      <span className="font-medium">{a.document_numero ?? a.document_type}</span>
                      <span className="text-sm text-muted">{a.document_type} · {a.action}</span>
                      {a.amount != null && <span className="tabular-nums">{money(Number(a.amount), 'TND', i18n.language)}</span>}
                      <span className="text-sm text-muted">{t('me.appr.by', { name: a.requested_by_nom ?? '—' })} · {fmt(a.created_at)}</span>
                      {mine(a) && <span className="rounded-full bg-accent-bg px-2.5 py-0.5 text-xs font-semibold text-accent">{t('me.appr.mine')}</span>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Section>
        </div>}
      </div>
    </div>
  )
}
