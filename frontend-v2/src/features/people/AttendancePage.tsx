import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { DateInput } from '../../components/DateInput'
import { inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { Stat, StatGrid } from '../../components/Stat'
import { api } from '../../lib/api'
import { isoToday } from '../../lib/dates'
import { fmtNum, fmtTime } from '../../lib/format'

type Shift = { id: number | null; user_id: number; prenom: string; nom: string; role: string; start_time: string | null; end_time: string | null; last_ping: string | null; hours_worked: number | string | null }
type State = 'absent' | 'unclosed' | 'open' | 'done'

/** Who was in on a given day, from the sign-ins of the operator screen; a forgotten end of shift can be fixed here. */
export function AttendancePage() {
  const { t } = useT()
  const qc = useQueryClient()
  const today = isoToday()
  const [day, setDay] = useState(today)
  const [fix, setFix] = useState<{ id: number; time: string } | null>(null)
  const [err, setErr] = useState('')
  const q = useQuery({ queryKey: ['attendance', day], queryFn: () => api<Shift[]>('/api/shifts/attendance', { params: { target_date: day } }) })
  const save = useMutation({
    mutationFn: (v: { id: number; time: string }) => api(`/api/shifts/${v.id}/end`, { method: 'PUT', body: { time: v.time } }),
    onSuccess: () => { setFix(null); void qc.invalidateQueries({ queryKey: ['attendance'] }) },
    onError: (e) => setErr((e as Error).message),
  })
  const state = (s: Shift): State => (s.id === null ? 'absent' : s.end_time ? 'done' : day < today ? 'unclosed' : 'open')
  const rows = q.data ?? []
  const count = (k: State) => rows.filter((r) => state(r) === k).length
  const tone: Record<State, string> = { absent: 'bg-danger-bg text-danger', unclosed: 'bg-warning-bg text-warning', open: 'bg-info-bg text-info', done: 'bg-success-bg text-success' }
  const columns: Col<Shift>[] = [
    { id: 'name', header: t('att.person'), accessor: (s) => `${s.prenom} ${s.nom}`, cell: (s) => <span className="font-medium">{s.prenom} {s.nom}</span> },
    { id: 'state', header: t('att.state'), accessor: (s) => t(`att.${state(s)}`), cell: (s) => <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone[state(s)]}`}>{t(`att.${state(s)}`)}</span> },
    { id: 'in', header: t('att.in'), accessor: (s) => s.start_time ?? '', cell: (s) => <span className="num">{fmtTime(s.start_time) || '—'}</span> },
    { id: 'out', header: t('att.out'), accessor: (s) => s.end_time ?? '', cell: (s) => <span className="num">{fmtTime(s.end_time) || '—'}</span> },
    // Without an end time the hours run only to the last sign of life, so they are not shown as worked.
    { id: 'hours', header: t('att.hours'), numeric: true, accessor: (s) => (s.end_time ? Number(s.hours_worked) || 0 : ''), cell: (s) => (s.end_time ? fmtNum(s.hours_worked, 2) : '—') },
    { id: 'fix', header: t('att.fixCol'), sortable: false, accessor: () => '', cell: (s) => s.id === null ? null : fix?.id === s.id ? (
      <span className="inline-flex items-center gap-2">
        <input type="time" aria-label={t('att.endOf', { name: `${s.prenom} ${s.nom}` })} value={fix.time} autoFocus onChange={(e) => setFix({ id: fix.id, time: e.target.value })} className={`${inputCls} w-28 py-1`} />
        <button type="button" disabled={!fix.time || save.isPending} onClick={() => save.mutate(fix)} className="rounded-md border border-line px-3 py-1 text-sm hover:border-accent">{t('common.save')}</button>
        <button type="button" onClick={() => setFix(null)} className="rounded-md px-2 py-1 text-sm text-muted">{t('common.cancel')}</button>
      </span>
    ) : <button type="button" onClick={() => { setErr(''); setFix({ id: s.id!, time: fmtTime(s.end_time) }) }} aria-label={t('att.fixNamed', { name: `${s.prenom} ${s.nom}` })} className="rounded-md border border-line px-3 py-1 text-sm hover:border-accent">{t('att.fix')}</button> },
  ]
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.i.attendance')} subtitle={t('att.subtitle')} />
      <label className="block w-48 text-sm font-medium">{t('att.day')}<DateInput value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className={`${inputCls} mt-1`} /></label>
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      {q.error ? <QueryError error={q.error} onRetry={() => q.refetch()} /> : (
        <>
          <StatGrid cols={3} label={t('nav.i.attendance')}>
            <Stat label={t('att.present')} value={rows.length - count('absent')} />
            <Stat label={t('att.absent')} value={count('absent')} tone={count('absent') ? 'danger' : undefined} />
            <Stat label={t('att.unclosed')} value={count('unclosed')} tone={count('unclosed') ? 'warning' : undefined} />
          </StatGrid>
          <DataTable id="attendance" rows={rows} columns={columns} getRowId={(s) => s.user_id} loading={q.isLoading} exportName={`presence_${day}`} />
        </>
      )}
    </div>
  )
}
