import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Play, CheckCircle2, RefreshCw } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Stat, StatGrid } from '../../../components/Stat'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { fmtDate } from '../../../lib/format'
import { useConfirm } from '../../../components/confirmContext'

type Op = { id: number; of_id?: number; ordre?: number; operation_nom?: string; statut?: string; debut?: string | null; machine_id?: number | null; machine_nom?: string | null; operateurs_noms?: string | null }
type OF = { id: number; numero: string; statut: string; produit_nom?: string; quantite?: number; client_nom?: string | null; date_echeance?: string | null; created_at?: string; operations?: Op[] }
type Machine = { id: number; code?: string; nom: string; statut: string }

const REFRESH_S = 30
const NEXT: Record<string, string> = { PENDING: 'IN_PROGRESS', IN_PROGRESS: 'COMPLETED' }
const FILTERS = ['running', 'completed', 'all'] as const
type Filter = (typeof FILTERS)[number]

const isLate = (o: OF) => o.statut === 'IN_PROGRESS' && !!o.date_echeance && o.date_echeance.slice(0, 10) < isoToday()
const minutesSince = (debut: string | null | undefined, now: number) => {
  if (!debut) return null
  const m = Math.floor((now - new Date(debut.replace(' ', 'T')).getTime()) / 60000)
  return Number.isFinite(m) && m >= 0 ? m : null
}
const pct = (o: OF) => {
  const ops = o.operations ?? []
  return ops.length ? Math.round((ops.filter((x) => x.statut === 'COMPLETED').length / ops.length) * 100) : o.statut === 'COMPLETED' ? 100 : 0
}

export function MonitorPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const ask = useConfirm()
  const [filter, setFilter] = useState<Filter>('running')
  const [err, setErr] = useState('')
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])

  const opts = { refetchInterval: REFRESH_S * 1000, refetchIntervalInBackground: false }
  const ofsQ = useQuery({ queryKey: ['monitor-ofs'], queryFn: () => api<OF[]>('/api/of', { params: { limit: 500 } }), ...opts })
  const machQ = useQuery({ queryKey: ['monitor-machines'], queryFn: () => api<Machine[]>('/api/machines'), ...opts })
  const ofs = useMemo(() => ofsQ.data ?? [], [ofsQ.data])
  const machines = machQ.data ?? []

  const advance = useMutation({
    mutationFn: ({ ofId, op, next }: { ofId: number; op: Op; next: string }) => api(`/api/of/${ofId}/operations/${op.id}`, { method: 'PUT', body: { statut: next } }),
    onMutate: () => setErr(''),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['monitor-ofs'] }),
    onError: (e) => setErr(e instanceof Error && e.message ? e.message : t('mon.advanceError')),
  })

  // Finishing cannot be undone from this screen: ask first.
  async function step(ofId: number, numero: string, op: Op, next: string) {
    if (next === 'COMPLETED' && !(await ask({ title: t('mon.finish'), message: t('mon.finishAsk', { nom: op.operation_nom ?? '', numero }), confirmLabel: t('mon.finish'), tone: 'primary' }))) return
    advance.mutate({ ofId, op, next })
  }

  const running = useMemo(() => ofs.filter((o) => o.statut === 'IN_PROGRESS'), [ofs])
  const done = ofs.filter((o) => o.statut === 'COMPLETED')
  const late = running.filter(isLate)
  const activeOps = useMemo(() => running.flatMap((o) => (o.operations ?? []).filter((x) => x.statut === 'IN_PROGRESS').map((op) => ({ of: o, op }))), [running])
  const machineStatus = (s: string) => t(`status.machine.${s}`)
  const bottleneck = useMemo(() => {
    const c: Record<string, number> = {}
    for (const { op } of activeOps) if (op.operation_nom) c[op.operation_nom] = (c[op.operation_nom] ?? 0) + 1
    const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0]
    return top && top[1] >= 2 ? { nom: top[0], n: top[1] } : null
  }, [activeOps])
  const operators = useMemo(() => {
    const m = new Map<string, { of: OF; op: Op }[]>()
    for (const a of activeOps) for (const n of (a.op.operateurs_noms ?? '').split(',').map((s) => s.trim()).filter(Boolean)) m.set(n, [...(m.get(n) ?? []), a])
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [activeOps])
  const down = machines.filter((m) => m.statut === 'EN_PANNE' || m.statut === 'EN_MAINTENANCE')
  const activeMachines = machines.filter((m) => m.statut === 'OPERATIONNELLE').length
  const completion = running.length + done.length ? Math.round((done.length / (running.length + done.length)) * 100) : 0

  const shown = filter === 'running' ? running : filter === 'completed' ? done : [...running, ...done]
  const elapsed = (debut?: string | null) => {
    const m = minutesSince(debut, now)
    if (m === null) return ''
    return m < 60 ? t('mon.elapsedMin', { m }) : t('mon.elapsed', { h: Math.floor(m / 60), m: m % 60 })
  }
  const error = ofsQ.error ?? machQ.error
  const time = ofsQ.dataUpdatedAt ? new Date(ofsQ.dataUpdatedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''
  const filterOptions = FILTERS.map((v) => ({ value: v, label: t(`mon.filter.${v}`) }))
  const refetch = () => { ofsQ.refetch(); machQ.refetch() }

  return (
    <div>
      <PageHeader
        title={t('mon.title')}
        subtitle={t('mon.subtitle')}
        actions={
          <div className="flex items-center gap-3 text-sm text-muted">
            {time && <span title={t('mon.auto', { s: REFRESH_S })}>{t('mon.updated', { time })}</span>}
            <button type="button" onClick={refetch} className="inline-flex items-center gap-1 rounded-md border border-line px-3 py-1.5 font-medium text-fg hover:border-accent">
              <RefreshCw size={14} aria-hidden className={ofsQ.isFetching ? 'animate-spin' : ''} />{t('mon.refresh')}
            </button>
          </div>
        }
      />
      {error ? <QueryError error={error} onRetry={refetch} /> : (
        <>
          <StatGrid cols={5} className="mb-4">
            <Stat label={t('mon.kpi.running')} value={running.length} tone="warning" />
            <Stat label={t('mon.kpi.late')} value={late.length} tone="danger" />
            <Stat label={t('mon.kpi.done')} value={done.length} tone="success" />
            <Stat label={t('mon.kpi.machines')} value={activeMachines} hint={t('mon.kpi.machinesOf', { n: machines.length })} />
            <Stat label={t('mon.kpi.completion')} value={completion} format={(n) => `${Math.round(n)} %`} />
          </StatGrid>

          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <section className="rounded-xl border border-line bg-surface p-4">
              <h2 className="mb-2 font-semibold">{t('mon.alerts')}</h2>
              {!late.length && !down.length && !bottleneck ? <p className="text-sm text-muted">{t('mon.alerts.none')}</p> : (
                <ul className="space-y-1 text-sm">
                  {late.map((o) => <li key={`l${o.id}`} className="rounded bg-danger-bg text-danger"><Link to={`/production/work-orders/${o.id}`} className="block px-2 py-1 underline-offset-2 hover:underline">{t('mon.alert.late', { numero: o.numero, date: fmtDate(o.date_echeance) })}</Link></li>)}
                  {down.map((m) => <li key={`m${m.id}`} className={`rounded ${m.statut === 'EN_PANNE' ? 'bg-danger-bg text-danger' : 'bg-warning-bg text-warning'}`}><Link to={`/production/maintenance?machine=${m.id}`} className="block px-2 py-1 underline-offset-2 hover:underline">{t('mon.alert.machine', { nom: m.nom, statut: machineStatus(m.statut) })}</Link></li>)}
                  {bottleneck && <li className="rounded bg-warning-bg px-2 py-1 text-warning">{t('mon.alert.bottleneck', bottleneck)}</li>}
                </ul>
              )}
            </section>
            <section className="rounded-xl border border-line bg-surface p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold">{t('mon.machines')}</h2>
                <Link to="/production/machines" className="text-sm text-accent hover:underline">{t('mon.machines.link')}</Link>
              </div>
              {!machines.length ? <p className="text-sm text-muted">{t('mon.machines.empty')}</p> : (
                <ul className="space-y-1.5 text-sm">
                  {machines.map((m) => {
                    const cur = activeOps.find((a) => a.op.machine_id === m.id)
                    return (
                      <li key={m.id} className="flex items-center justify-between gap-2">
                        <span><span className="font-medium">{m.nom}</span> <span className="text-muted">{cur ? `${cur.of.numero} · ${cur.op.operation_nom}` : t('mon.machines.idle')}</span></span>
                        <StatusBadge kind="machine" value={m.statut} />
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
            <section className="rounded-xl border border-line bg-surface p-4">
              <h2 className="mb-2 font-semibold">{t('mon.operators')}</h2>
              {!operators.length ? <p className="text-sm text-muted">{t('mon.operators.none')}</p> : (
                <ul className="space-y-1.5 text-sm">
                  {operators.map(([name, list]) => (
                    <li key={name}><span className="font-medium">{name}</span> <span className="text-muted">{list.map((a) => `${a.of.numero} · ${a.op.operation_nom}`).join(', ')}</span></li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="rounded-xl border border-line bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">{t('mon.ofs')}</h2>
              <div className="flex items-center gap-2 text-sm">
                <label htmlFor="mon-filter" className="text-muted">{t('mon.filter')}</label>
                <div className="w-44"><SmartSelect id="mon-filter" options={filterOptions} value={filter} onChange={(v) => setFilter((v as Filter) ?? 'running')} loading={ofsQ.isLoading} /></div>
              </div>
            </div>
            {err && <div role="alert" className="mb-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</div>}
            {!shown.length ? <p className="text-sm text-muted">{t('mon.empty')}</p> : (
              <div className="overflow-x-auto">
                <table className="stack-phone w-full text-start text-sm">
                  <thead className="text-xs uppercase text-muted">
                    <tr><th className="py-2 pe-3">{t('mon.col.of')}</th><th className="pe-3">{t('mon.col.product')}</th><th className="pe-3">{t('mon.col.progress')}</th><th className="pe-3">{t('mon.col.current')}</th><th>{t('mon.col.due')}</th></tr>
                  </thead>
                  <tbody>
                    {shown.map((o) => {
                      const ops = o.operations ?? []
                      const cur = ops.find((x) => x.statut === 'IN_PROGRESS')
                      const p = pct(o)
                      return (
                        <tr key={o.id} className="border-t border-line align-top">
                          <td className="py-2 pe-3">
                            <Link to={`/production/work-orders/${o.id}`} className="font-medium text-accent hover:underline">{o.numero}</Link>
                            {o.client_nom && <div className="text-xs text-muted">{o.client_nom}</div>}
                            <div className="mt-1 flex gap-1"><StatusBadge kind="of" value={o.statut} />{isLate(o) && <StatusBadge kind="mon" value="LATE" />}</div>
                          </td>
                          <td className="pe-3"><div className="font-medium">{o.produit_nom}</div><div className="text-xs text-muted">{t('mon.qty', { n: o.quantite ?? 0 })}</div></td>
                          <td className="pe-3">
                            <div className="mb-1 flex items-center gap-2"><div className="h-1.5 w-32 overflow-hidden rounded bg-surface-3"><div className="h-full bg-success" style={{ width: `${p}%` }} /></div><span className="text-xs text-muted">{p}%</span></div>
                            {!ops.length ? <span className="text-xs text-muted">{t('mon.noOps')}</span> : (
                              <div className="flex flex-wrap gap-1">
                                {ops.map((op) => {
                                  const next = o.statut === 'COMPLETED' ? undefined : NEXT[op.statut ?? 'PENDING']
                                  return (
                                    <span key={op.id} className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-xs">
                                      <StatusBadge kind="ofop" value={op.statut ?? 'PENDING'} />
                                      {op.operation_nom}
                                      {next && (
                                        <button type="button" disabled={advance.isPending} aria-label={t(next === 'IN_PROGRESS' ? 'mon.start' : 'mon.complete', { nom: op.operation_nom ?? '' })} onClick={() => step(o.id, o.numero, op, next)} className="inline-flex min-h-10 items-center gap-1 rounded-md border border-line px-2 font-medium text-accent hover:border-accent hover:bg-accent-bg disabled:text-disabled">
                                          {next === 'IN_PROGRESS' ? <Play size={14} aria-hidden /> : <CheckCircle2 size={14} aria-hidden />}{t(next === 'IN_PROGRESS' ? 'mon.go' : 'mon.finish')}
                                        </button>
                                      )}
                                    </span>
                                  )
                                })}
                              </div>
                            )}
                          </td>
                          <td className="pe-3 text-xs">
                            {cur ? <><div className="font-medium">{cur.operation_nom}</div><div className="text-muted">{elapsed(cur.debut)}</div></>
                              : o.statut !== 'COMPLETED' && ops.length && ops.every((x) => x.statut === 'COMPLETED') ? <span className="text-success">{t('mon.allDone')}</span>
                              : o.statut !== 'COMPLETED' ? <span className="text-muted">{t('mon.waiting')}</span> : null}
                          </td>
                          <td className={isLate(o) ? 'text-danger' : 'text-muted'}>{fmtDate(o.date_echeance)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
