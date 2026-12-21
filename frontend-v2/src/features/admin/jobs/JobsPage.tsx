import { useState } from 'react'
import { RotateCw, XCircle } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { StatusBadge } from '../../../components/StatusBadge'
import { useConfirm } from '../../../components/confirmContext'
import { api } from '../../../lib/api'
import { fmtDate } from '../../../lib/format'

export type Job = {
  id: number; type: string; status: string; attempts: number; max_attempts: number
  last_error?: string | null; created_at?: string | null; finished_at?: string | null; request_id?: string | null
  payload?: Record<string, unknown>
}
type Service = { name: string; state: 'closed' | 'open' | 'half_open'; failures: number; retry_in: number }
type Counts = Record<'queued' | 'running' | 'done' | 'failed' | 'cancelled', number>
export type JobsAnswer = { stats: { counts: Counts; oldest_waiting_seconds: number | null }; services: Service[]; jobs: Job[] }

const FILTERS = ['failed', 'queued', 'running', 'done', 'cancelled'] as const
type Filter = (typeof FILTERS)[number]
const CAN_RETRY = ['failed', 'cancelled']
const CAN_CANCEL = ['queued', 'failed']

/** What the job is about, for a person: the recipient of an e-mail, else its subject. */
const targetOf = (j: Job) => String(j.payload?.to ?? j.payload?.subject ?? '')

/** Administrators: background jobs (e-mails to send), the ones that failed, and the state of the outside services. */
export function JobsPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const confirm = useConfirm()
  const [filter, setFilter] = useState<Filter>('failed')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const q = useQuery({
    queryKey: ['admin-jobs', filter],
    queryFn: () => api<JobsAnswer>('/api/admin/jobs', { params: { status: filter, limit: 100 } }),
    refetchInterval: 15_000,
  })
  const act = useMutation({
    mutationFn: ({ id, what }: { id: number; what: 'retry' | 'cancel' }) => api(`/api/admin/jobs/${id}/${what}`, { method: 'POST' }),
    onSuccess: (_d, v) => { setError(''); setNotice(t(v.what === 'retry' ? 'jobs.retried' : 'jobs.cancelled', { id: v.id })); void qc.invalidateQueries({ queryKey: ['admin-jobs'] }) },
    onError: (e) => { setNotice(''); setError((e as Error).message) },
  })
  const cancel = async (j: Job) => {
    if (await confirm({ message: t('jobs.cancelConfirm', { id: j.id }), tone: 'danger' })) act.mutate({ id: j.id, what: 'cancel' })
  }

  const columns: Col<Job>[] = [
    { id: 'id', header: t('jobs.col.id'), accessor: (j) => j.id, numeric: true },
    { id: 'type', header: t('jobs.col.type'), accessor: (j) => (j.type === 'email' ? t('jobs.type.email') : j.type), cell: (j) => <span className="whitespace-nowrap">{j.type === 'email' ? t('jobs.type.email') : j.type}</span> },
    { id: 'status', header: t('jobs.col.status'), accessor: (j) => j.status, cell: (j) => <span className="whitespace-nowrap"><StatusBadge kind="job" value={j.status} /></span> },
    { id: 'attempts', header: t('jobs.col.attempts'), accessor: (j) => j.attempts, cell: (j) => <span className="num">{j.attempts}/{j.max_attempts}</span>, numeric: true },
    { id: 'target', header: t('jobs.col.target'), accessor: targetOf },
    { id: 'error', header: t('jobs.col.error'), accessor: (j) => j.last_error ?? '', cell: (j) => <span className="line-clamp-2 max-w-[16rem] break-words text-sm text-danger">{j.last_error}</span> },
    { id: 'created', header: t('jobs.col.created'), accessor: (j) => j.created_at ?? '', cell: (j) => <span className="whitespace-nowrap" title={j.created_at ? fmtDate(j.created_at, true) : ''}>{j.created_at ? fmtDate(j.created_at) : ''}</span> },
    { id: 'ref', header: t('jobs.col.ref'), accessor: (j) => j.request_id ?? '', mono: true, hidden: true },
    {
      id: 'actions', header: t('jobs.col.actions'), accessor: () => '', sortable: false,
      cell: (j) => (
        <span className="flex gap-2">
          {CAN_RETRY.includes(j.status) && (
            <button type="button" disabled={act.isPending} onClick={() => act.mutate({ id: j.id, what: 'retry' })} aria-label={t('jobs.retryLabel', { id: j.id })}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-accent px-2.5 py-1 text-sm font-medium text-accent hover:bg-accent-bg disabled:opacity-60">
              <RotateCw size={14} aria-hidden />{t('jobs.retry')}
            </button>
          )}
          {CAN_CANCEL.includes(j.status) && (
            <button type="button" disabled={act.isPending} onClick={() => void cancel(j)} aria-label={t('jobs.cancelLabel', { id: j.id })}
              title={t('jobs.cancel')} className="inline-flex items-center rounded-md border border-line px-2 py-1 text-sm hover:bg-surface-3 disabled:opacity-60">
              <XCircle size={16} aria-hidden />
            </button>
          )}
        </span>
      ),
    },
  ]

  if (q.error) return <QueryError error={q.error} onRetry={() => q.refetch()} />
  const d = q.data
  const down = (d?.services ?? []).filter((s) => s.state !== 'closed')
  const waiting = d?.stats.oldest_waiting_seconds

  return (
    <div className="space-y-4">
      <PageHeader title={t('jobs.title')} subtitle={t('jobs.subtitle')} />
      {notice && <p role="status" className="rounded-md bg-success-bg px-3 py-2 text-success">{notice}</p>}
      {error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{error}</p>}

      <section aria-label={t('jobs.services.title')} className="rounded-xl border border-line bg-surface-2 p-4">
        <h2 className="mb-2 font-semibold">{t('jobs.services.title')}</h2>
        {(d?.services ?? []).length === 0 ? (
          <p className="text-sm text-success">{t('jobs.services.allGood')}</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {(d?.services ?? []).map((s) => (
              <li key={s.name} className="flex flex-wrap items-center gap-x-3">
                <span className="font-medium">{s.name}</span>
                <StatusBadge kind="svc" value={s.state} />
                {s.state === 'open' && <span className="text-muted">{t('jobs.services.retryIn', { n: s.retry_in })}</span>}
              </li>
            ))}
          </ul>
        )}
        {down.length > 0 && <p className="mt-2 text-xs text-muted">{t('jobs.services.note')}</p>}
      </section>

      <div role="tablist" aria-label={t('jobs.col.status')} className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-sm ${filter === f ? 'border-accent bg-accent-bg font-semibold text-accent' : 'border-line hover:bg-surface-3'}`}>
            {t(`status.job.${f}`)} <span className="num text-muted">({d ? d.stats.counts[f] : '…'})</span>
          </button>
        ))}
      </div>
      {typeof waiting === 'number' && waiting > 120 && <p role="status" className="rounded-md bg-warning-bg px-3 py-2 text-warning">{t('jobs.stuck', { n: waiting })}</p>}

      <DataTable id="admin-jobs" rows={d?.jobs ?? []} columns={columns} getRowId={(j) => j.id} loading={q.isLoading}
        empty={{ text: t(filter === 'failed' ? 'jobs.empty.failed' : 'jobs.empty.other') }} />
    </div>
  )
}
