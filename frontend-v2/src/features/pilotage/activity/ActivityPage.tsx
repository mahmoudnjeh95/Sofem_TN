import { useMemo, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect, type Option } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { addDays, isoToday } from '../../../lib/dates'
import { PAGE_SIZE, diffRows, fmtDateTime, hoursForRange, inRange, parsePayload, refOf, userName, type ActivityPage as LogPage, type ActivityRow, type ActivityStats, type Period } from './activityLogic'
import { DateInput } from '../../../components/DateInput'
import { Link } from 'react-router-dom'

/** Records that have their own page. A deleted one has nothing left to open. */
const RECORD_PAGES: Record<string, string> = { OF: '/production/work-orders', FACTURE: '/sales/invoices', COMMANDE_CLIENT: '/sales/orders', CLIENT: '/sales/customers', BR: '/purchasing/receipts', BL: '/sales/delivery', BC: '/purchasing/orders', DEVIS: '/sales/quotes', FA: '/purchasing/invoices', DEMANDE_PRIX: '/purchasing/rfq' }
const recordPath = (r: ActivityRow) => (RECORD_PAGES[r.entity_type] && r.entity_id != null && r.action !== 'DELETE' ? `${RECORD_PAGES[r.entity_type]}/${r.entity_id}` : null)

type AuthUser = { id: number; nom: string; prenom: string }

/** Read-only audit trail. The API filters by user, action, entity type and a `hours` window; a custom date range is pushed through `hours` and its end bound is applied client-side. */
export function ActivityPage() {
  const { t, i18n } = useT()
  const [period, setPeriod] = useState<Period>('24')
  const [range, setRange] = useState({ from: addDays(isoToday(), -6), to: isoToday() })
  const [userId, setUserId] = useState<number | null>(null)
  const [action, setAction] = useState<string | null>(null)
  const [entity, setEntity] = useState<string | null>(null)
  const [cur, setCur] = useState<ActivityRow | null>(null)
  const [mountedAt] = useState(() => Date.now())

  const custom = period === 'custom'
  const hours = useMemo(() => (custom ? hoursForRange(range.from, mountedAt) : Number(period)), [custom, range.from, period, mountedAt])
  const rangeBad = custom && !!range.from && !!range.to && range.from > range.to

  const logs = useInfiniteQuery({
    queryKey: ['activity-logs', hours, userId, action, entity],
    queryFn: ({ pageParam }) =>
      api<LogPage>('/api/auth/activity-logs', { params: { hours, user_id: userId, action, entity_type: entity, limit: PAGE_SIZE, offset: pageParam } }),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.has_more ? last.offset + last.limit : undefined),
  })
  // Facet sources. Failures leave the dropdowns empty rather than blocking the table.
  const stats = useQuery({ queryKey: ['activity-stats', hours], queryFn: () => api<ActivityStats>('/api/auth/activity-logs/stats', { params: { hours } }), retry: false })
  const users = useQuery({ queryKey: ['auth-users'], queryFn: () => api<AuthUser[]>('/api/auth/users'), retry: false, staleTime: 5 * 60_000 })

  const rows = useMemo(() => (logs.data?.pages ?? []).flatMap((p) => p.rows), [logs.data])
  const total = logs.data?.pages[0]?.total ?? 0
  const visible = useMemo(() => (custom ? rows.filter((r) => inRange(r.created_at, range.from, range.to)) : rows), [custom, rows, range])

  const withSelected = <V extends string | number>(opts: Option[], v: V | null): Option[] =>
    v !== null && !opts.some((o) => o.value === v) ? [...opts, { value: v, label: String(v) }] : opts
  const periodOptions: Option[] = [
    { value: '24', label: t('act.p24h') },
    { value: '168', label: t('act.p7d') },
    { value: '720', label: t('act.p30d') },
    { value: '2160', label: t('act.p90d') },
    { value: 'custom', label: t('act.pCustom') },
  ]
  const userOptions = withSelected((users.data ?? []).map((u) => ({ value: u.id, label: `${u.prenom} ${u.nom}`.trim() })), userId)
  const actionOptions = withSelected(
    [...new Set((stats.data?.by_action_type ?? []).map((r) => r.action))].map((v) => ({ value: v, label: t(`status.act.${v}`, { defaultValue: v }) })),
    action,
  )
  const entityOptions = withSelected(
    [...new Set((stats.data?.by_action_type ?? []).map((r) => r.entity_type))].map((v) => ({ value: v, label: t(`act.entity.${v}`, { defaultValue: v }) })),
    entity,
  )
  const hasFilters = userId !== null || action !== null || entity !== null

  const columns: Col<ActivityRow>[] = [
    { id: 'at', header: t('act.colDate'), accessor: (r) => r.created_at, cell: (r) => <span className="num whitespace-nowrap text-muted">{fmtDateTime(r.created_at, i18n.language)}</span> },
    { id: 'user', header: t('act.colUser'), accessor: (r) => userName(r, t('act.system')) },
    { id: 'action', header: t('act.colAction'), accessor: (r) => r.action, cell: (r) => <StatusBadge kind="act" value={r.action} /> },
    {
      id: 'entity', header: t('act.colEntity'), accessor: (r) => t(`act.entity.${r.entity_type}`, { defaultValue: r.entity_type }),
      cell: (r) => (
        <div>
          <div>{t(`act.entity.${r.entity_type}`, { defaultValue: r.entity_type })}</div>
          <div className="num text-xs text-muted">{refOf(r)}</div>
        </div>
      ),
    },
    { id: 'details', header: t('act.colDetails'), accessor: (r) => r.changes_summary, cell: (r) => <span className="line-clamp-2 max-w-md">{r.changes_summary || '—'}</span> },
  ]

  return (
    <div>
      <PageHeader title={t('act.title')} subtitle={t('act.subtitle')} />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-52"><SmartSelect ariaLabel={t('act.fPeriod')} options={periodOptions} value={period} onChange={(v) => setPeriod((v === null ? '24' : String(v)) as Period)} /></div>
        {custom && (
          <>
            <Field label={t('act.fFrom')} htmlFor="act-from" className="w-44"><DateInput id="act-from" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className={inputCls} /></Field>
            <Field label={t('act.fTo')} htmlFor="act-to" className="w-44"><DateInput id="act-to" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className={inputCls} /></Field>
          </>
        )}
        <div className="w-full sm:w-56"><SmartSelect ariaLabel={t('act.fUser')} placeholder={t('act.fUser')} options={userOptions} value={userId} clearable onChange={(v) => setUserId(v === null ? null : Number(v))} /></div>
        <div className="w-full sm:w-52"><SmartSelect ariaLabel={t('act.fAction')} placeholder={t('act.fAction')} options={actionOptions} value={action} clearable onChange={(v) => setAction(v === null ? null : String(v))} /></div>
        <div className="w-full sm:w-56"><SmartSelect ariaLabel={t('act.fEntity')} placeholder={t('act.fEntity')} options={entityOptions} value={entity} clearable onChange={(v) => setEntity(v === null ? null : String(v))} /></div>
        {hasFilters && <button type="button" onClick={() => { setUserId(null); setAction(null); setEntity(null) }} className="rounded-md border border-line px-3 py-2 text-fg hover:border-accent">{t('act.clearFilters')}</button>}
      </div>
      {rangeBad && <p role="alert" className="mb-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{t('act.rangeInvalid')}</p>}

      {logs.error ? <QueryError error={logs.error} onRetry={() => logs.refetch()} /> : (
        <>
          <DataTable id="activity" rows={visible} columns={columns} getRowId={(r) => r.id} loading={logs.isLoading} onRowClick={setCur} exportName="activity" />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
            <span>{t('act.loaded', { loaded: rows.length, total })}</span>
            {logs.hasNextPage && (
              <button type="button" onClick={() => logs.fetchNextPage()} disabled={logs.isFetchingNextPage} className="rounded-md border border-line px-3 py-2 text-fg hover:border-accent disabled:opacity-60">
                {logs.isFetchingNextPage ? t('common.loading') : t('act.loadMore')}
              </button>
            )}
          </div>
        </>
      )}

      <Drawer open={cur !== null} onOpenChange={(o) => { if (!o) setCur(null) }} title={t('act.detailTitle')} width="max-w-2xl">
        {cur && <Detail row={cur} />}
      </Drawer>
    </div>
  )
}

function Detail({ row }: { row: ActivityRow }) {
  const { t, i18n } = useT()
  const oldP = parsePayload(row.old_value)
  const newP = parsePayload(row.new_value)
  const hasOld = oldP !== null && oldP !== undefined
  const hasNew = newP !== null && newP !== undefined
  const diff = diffRows(row.old_value, row.new_value)
  const show = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'boolean' ? (v ? t('act.yes') : t('act.no')) : typeof v === 'object' ? JSON.stringify(v) : String(v))
  const raw = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2))
  const entityText = t(`act.entity.${row.entity_type}`, { defaultValue: row.entity_type })

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted">{t('act.colDate')}</dt><dd className="num">{fmtDateTime(row.created_at, i18n.language)}</dd>
        <dt className="text-muted">{t('act.colUser')}</dt><dd>{userName(row, t('act.system'))}</dd>
        <dt className="text-muted">{t('act.colAction')}</dt><dd><StatusBadge kind="act" value={row.action} /></dd>
        <dt className="text-muted">{t('act.colEntity')}</dt><dd>{entityText}</dd>
        <dt className="text-muted">{t('act.detailRef')}</dt><dd className="num">{refOf(row)}{recordPath(row) && <Link to={recordPath(row)!} className="ms-3 font-medium text-accent hover:underline">{t('act.open')}</Link>}</dd>
        <dt className="text-muted">{t('act.colDetails')}</dt><dd>{row.changes_summary || '—'}</dd>
      </dl>

      <section>
        <h3 className="mb-2 font-semibold">{t('act.changes')}</h3>
        {diff === null ? (
          !hasOld && !hasNew ? <p className="text-muted">{t('act.changesNone')}</p> : (
            <div className="grid gap-3 sm:grid-cols-2">
              {hasOld && <pre className="overflow-auto rounded-md bg-surface-2 p-3 text-xs">{raw(oldP)}</pre>}
              {hasNew && <pre className="overflow-auto rounded-md bg-surface-2 p-3 text-xs">{raw(newP)}</pre>}
            </div>
          )
        ) : diff.length === 0 ? <p className="text-muted">{t('act.changesNone')}</p> : (
          <div className="overflow-x-auto rounded-md border border-line">
            <table className="stack-phone w-full text-start text-sm">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th scope="col" className="px-3 py-2 font-medium">{t('act.field')}</th>
                  {hasOld && <th scope="col" className="px-3 py-2 font-medium">{t('act.before')}</th>}
                  {hasNew && <th scope="col" className="px-3 py-2 font-medium">{t('act.after')}</th>}
                </tr>
              </thead>
              <tbody>
                {diff.map((r) => (
                  <tr key={r.key} className={`border-b border-line last:border-0 ${r.changed ? 'bg-accent-bg' : ''}`}>
                    <td className="px-3 py-2 align-top">
                      <code className="text-xs">{r.key}</code>
                      {r.changed && <span className="ms-2 rounded bg-surface-3 px-1.5 py-0.5 text-xs font-medium text-accent">{t('act.changed')}</span>}
                    </td>
                    {hasOld && <td className="break-all px-3 py-2 align-top">{show(r.before)}</td>}
                    {hasNew && <td className="break-all px-3 py-2 align-top font-medium">{show(r.after)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <details className="rounded-md border border-line p-3">
        <summary className="cursor-pointer text-sm text-muted">{t('act.rawJson')}</summary>
        <pre className="mt-2 overflow-auto text-xs">{JSON.stringify({ old_value: oldP ?? null, new_value: newP ?? null }, null, 2)}</pre>
      </details>
    </div>
  )
}
