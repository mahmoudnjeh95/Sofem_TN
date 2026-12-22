import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { StatusBadge } from '../../components/StatusBadge'
import { ApiError, api } from '../../lib/api'
import { isoToday } from '../../lib/dates'
import { useOrdres } from '../../lib/queries'
import { fmtDate } from '../../lib/format'

type NC = { id: number; nc_numero: string; type_defaut: string; description?: string | null; gravite: string; statut: string; of_id?: number | null; of_numero?: string | null; cq_id?: number | null; cq_numero?: string | null; responsable_id?: number | null; responsable_nom?: string | null; responsable_prenom?: string | null; detected_at?: string; sla_age_days?: number; sla_target_days?: number; sla_overdue?: boolean; action_corrective?: string | null }
type Op = { id: number; nom: string; prenom: string }
type CQLite = { id: number; cq_numero: string }
type Tl = { id: number; timestamp_utc: string; user_nom?: string | null; changes_summary?: string | null }
type F = { defect: string; description: string; gravite: string; of: number | null; cq: number | null; owner: number | null; action: string }
const SEVERITIES = ['MINEURE', 'MAJEURE', 'CRITIQUE']
const FORM = 'nc-form'
const empty = (): F => ({ defect: '', description: '', gravite: 'MINEURE', of: null, cq: null, owner: null, action: '' })
const fromNC = (n: NC): F => ({ defect: n.type_defaut, description: n.description ?? '', gravite: n.gravite, of: n.of_id ?? null, cq: n.cq_id ?? null, owner: n.responsable_id ?? null, action: n.action_corrective ?? '' })

export function NonConformitiesPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['qualite', 'nc'], queryFn: () => api<NC[]>('/api/qualite/nc') })
  const { data: ofs = [], isLoading: ofsLoading } = useOrdres()
  const { data: cqs = [], isLoading: cqsLoading } = useQuery({ queryKey: ['qualite', 'cq'], queryFn: () => api<CQLite[]>('/api/qualite/controles') })
  const { data: ops = [], isLoading: opsLoading } = useQuery({ queryKey: ['operateurs'], queryFn: () => api<Op[]>('/api/operateurs') })
  const fromCq = Number(params.get('cq')) || null
  const fromOf = Number(params.get('of')) || null
  const [open, setOpen] = useState(!!fromCq || !!fromOf)
  const [cur, setCur] = useState<NC | null>(null)
  const [f, setF] = useState<F>(() => ({ ...empty(), cq: fromCq, of: fromOf }))
  const [err, setErr] = useState('')
  const [defectErr, setDefectErr] = useState('')
  const [dupe, setDupe] = useState(false)
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const refresh = () => qc.invalidateQueries({ queryKey: ['qualite'] })

  const ofOptions = useMemo(() => ofs.map((o) => ({ value: o.id, label: o.produit_nom ? `${o.numero} · ${o.produit_nom}` : o.numero, keywords: [o.produit_nom ?? ''] })), [ofs])
  const cqOptions = useMemo(() => cqs.map((c) => ({ value: c.id, label: c.cq_numero })), [cqs])
  const opOptions = useMemo(() => ops.map((o) => ({ value: o.id, label: `${o.prenom} ${o.nom}` })), [ops])
  const sevOptions = SEVERITIES.map((v) => ({ value: v, label: t(`status.gravite.${v}`) }))

  const save = useMutation({
    mutationFn: (confirmDuplicate: boolean) => {
      if (cur) {
        const body: Record<string, unknown> = { gravite: f.gravite }
        if (f.owner !== null) body.responsable_id = f.owner
        if (f.action.trim()) body.action_corrective = f.action.trim()
        return api(`/api/qualite/nc/${cur.id}`, { method: 'PUT', body })
      }
      const body: Record<string, unknown> = { type_defaut: f.defect.trim(), gravite: f.gravite, statut: 'OUVERTE' }
      if (f.description.trim()) body.description = f.description.trim()
      if (f.of !== null) body.of_id = f.of
      if (f.cq !== null) body.cq_id = f.cq
      if (f.owner !== null) body.responsable_id = f.owner
      if (f.action.trim()) body.action_corrective = f.action.trim()
      if (confirmDuplicate) body.confirm_duplicate = true
      return api('/api/qualite/nc', { method: 'POST', body })
    },
    onSuccess: refresh,
  })
  const clearParams = () => { if (params.has('cq') || params.has('of')) setParams({}, { replace: true }) }
  const onOpenChange = (o: boolean) => { setOpen(o); if (!o) clearParams() }
  const openNew = () => { setCur(null); setF(empty()); setErr(''); setDefectErr(''); setDupe(false); setOpen(true) }
  const openRow = (n: NC) => { setCur(n); setF(fromNC(n)); setErr(''); setDefectErr(''); setDupe(false); setOpen(true) }
  async function run(confirmDuplicate: boolean) {
    setErr(''); setDupe(false)
    if (!cur && !f.defect.trim()) return setDefectErr(t('nc.defectRequired'))
    setDefectErr('')
    try { await save.mutateAsync(confirmDuplicate); onOpenChange(false) } catch (x) { setErr((x as Error).message); setDupe(x instanceof ApiError && x.status === 409) }
  }
  const owner = (n: NC) => [n.responsable_prenom, n.responsable_nom].filter(Boolean).join(' ')
  const sla = (n: NC) => t(n.sla_overdue ? 'nc.slaLate' : 'nc.slaOk', { age: n.sla_age_days ?? 0, target: n.sla_target_days ?? 0 })
  const columns: Col<NC>[] = [
    { id: 'num', header: t('nc.number'), accessor: (n) => n.nc_numero },
    { id: 'defect', header: t('nc.defect'), accessor: (n) => n.type_defaut, cell: (n) => <span className="font-medium">{n.type_defaut}</span> },
    { id: 'grav', header: t('nc.severity'), accessor: (n) => n.gravite, cell: (n) => <StatusBadge kind="gravite" value={n.gravite} /> },
    { id: 'statut', header: t('nc.status'), accessor: (n) => n.statut, cell: (n) => <StatusBadge kind="nc" value={n.statut} /> },
    { id: 'of', header: t('nc.of'), accessor: (n) => n.of_numero },
    { id: 'cq', header: t('nc.cq'), accessor: (n) => n.cq_numero },
    { id: 'owner', header: t('nc.owner'), accessor: owner },
    { id: 'det', header: t('nc.detected'), accessor: (n) => n.detected_at, cell: (n) => fmtDate(n.detected_at) },
    { id: 'sla', header: t('nc.sla'), accessor: (n) => (n.statut === 'CLOTUREE' ? 0 : Number(n.sla_age_days ?? 0) - Number(n.sla_target_days ?? 0)), numeric: true, cell: (n) => (n.statut === 'CLOTUREE' ? '' : <span className={n.sla_overdue ? 'font-semibold text-danger' : 'text-muted'}>{sla(n)}</span>) },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.nonConformities')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('nc.new')}</button>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="nc" empty={{ text: t('empty.nonConformities'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.nonConformities')}</button> }} rows={data ?? []} columns={columns} getRowId={(n) => n.id} loading={isLoading} onRowClick={openRow} exportName="non-conformites"
          initialFacets={params.has('open') ? { open: t('nc.stillOpen') } : undefined}
          facets={[{ id: 'open', label: t('nc.filterOpen'), accessor: (n) => t(n.statut === 'CLOTUREE' ? 'nc.closedOnes' : 'nc.stillOpen') }, { id: 'statut', label: t('nc.filterStatus'), accessor: (n) => n.statut, format: (v) => t(`status.nc.${v}`, { defaultValue: String(v) }) }, { id: 'grav', label: t('nc.filterSeverity'), accessor: (n) => n.gravite, format: (v) => t(`status.gravite.${v}`, { defaultValue: String(v) }) }]} />
      )}
      <Drawer open={open} onOpenChange={onOpenChange} title={cur ? `${cur.nc_numero} — ${cur.type_defaut}` : t('nc.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => onOpenChange(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <div className="space-y-8">
            <form id={FORM} onSubmit={(e) => { e.preventDefault(); run(false) }} className="grid gap-4 sm:grid-cols-2" noValidate>
              <Field label={t('nc.defect')} htmlFor="n-defect" className="sm:col-span-2"><input id="n-defect" value={f.defect} readOnly={!!cur} onChange={(e) => set('defect', e.target.value)} className={inputCls} autoFocus={!cur} />{defectErr && <p className="mt-1 text-sm text-danger">{defectErr}</p>}</Field>
              <Field label={t('nc.severity')} htmlFor="n-grav"><SmartSelect id="n-grav" options={sevOptions} value={f.gravite} onChange={(v) => set('gravite', v === null ? 'MINEURE' : String(v))} /></Field>
              <Field label={t('nc.owner')} htmlFor="n-owner"><SmartSelect id="n-owner" options={opOptions} value={f.owner} clearable loading={opsLoading} onChange={(v) => set('owner', v === null ? null : Number(v))} /></Field>
              <Field label={t('nc.of')} htmlFor="n-of">{cur ? <input id="n-of" readOnly value={cur.of_numero ?? ''} className={inputCls} /> : <SmartSelect id="n-of" options={ofOptions} value={f.of} clearable loading={ofsLoading} onChange={(v) => set('of', v === null ? null : Number(v))} />}</Field>
              <Field label={t('nc.cq')} htmlFor="n-cq">{cur ? <input id="n-cq" readOnly value={cur.cq_numero ?? ''} className={inputCls} /> : <SmartSelect id="n-cq" options={cqOptions} value={f.cq} clearable loading={cqsLoading} onChange={(v) => set('cq', v === null ? null : Number(v))} />}</Field>
              {!cur && <Field label={t('nc.description')} htmlFor="n-desc" className="sm:col-span-2"><textarea id="n-desc" rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} className={inputCls} /></Field>}
              <Field label={t('nc.action')} htmlFor="n-action" className="sm:col-span-2"><textarea id="n-action" rows={2} value={f.action} onChange={(e) => set('action', e.target.value)} className={inputCls} /></Field>
              {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
              {dupe && <button type="button" onClick={() => run(true)} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent sm:col-span-2">{t('nc.duplicateAnyway')}</button>}
            </form>
            {cur && cur.statut !== 'CLOTUREE' && <Transitions nc={cur} action={f.action} onDone={() => { refresh(); onOpenChange(false) }} />}
            {cur && <Timeline id={cur.id} />}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function Transitions({ nc, action, onDone }: { nc: NC; action: string; onDone: () => void }) {
  const { t } = useT()
  const [closing, setClosing] = useState(false)
  const [checks, setChecks] = useState({ root: false, action: false, effective: false })
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const put = useMutation({ mutationFn: (body: Record<string, unknown>) => api(`/api/qualite/nc/${nc.id}`, { method: 'PUT', body }) })
  async function start() { setErr(''); try { await put.mutateAsync({ statut: 'EN_COURS' }); onDone() } catch (x) { setErr((x as Error).message) } }
  async function close() {
    setErr('')
    if (!checks.root || !checks.action || !checks.effective) return setErr(t('nc.closeNeedChecks'))
    if (!action.trim()) return setErr(t('nc.closeNeedAction'))
    if (reason.trim().length < 5) return setErr(t('nc.closeNeedReason'))
    try {
      await put.mutateAsync({ statut: 'CLOTUREE', action_corrective: action.trim(), closure_reason: reason.trim(), date_cloture: isoToday(), closure_checklist: { root_cause_identified: true, corrective_action_implemented: true, effectiveness_verified: true } })
      onDone()
    } catch (x) { setErr((x as Error).message) }
  }
  const box = (k: keyof typeof checks, label: string) => <label className="flex items-center gap-2"><input type="checkbox" checked={checks[k]} onChange={(e) => setChecks((s) => ({ ...s, [k]: e.target.checked }))} />{label}</label>
  return (
    <section className="border-t border-line pt-5">
      {!closing ? (
        <div className="flex flex-wrap gap-3">
          {nc.statut === 'OUVERTE' && <button type="button" onClick={start} disabled={put.isPending} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('nc.start')}</button>}
          <button type="button" onClick={() => setClosing(true)} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('nc.close')}</button>
        </div>
      ) : (
        <div className="space-y-3">
          <h3 className="font-semibold">{t('nc.closeTitle')}</h3>
          {box('root', t('nc.check.root'))}{box('action', t('nc.check.action'))}{box('effective', t('nc.check.effective'))}
          <Field label={t('nc.closeReason')} htmlFor="n-reason"><input id="n-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
          <button type="button" onClick={close} disabled={put.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('nc.closeConfirm')}</button>
        </div>
      )}
      {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
    </section>
  )
}

function Timeline({ id }: { id: number }) {
  const { t } = useT()
  const { data = [], isLoading } = useQuery({ queryKey: ['qualite', 'nc', id, 'timeline'], queryFn: () => api<Tl[]>(`/api/qualite/nc/${id}/timeline`), retry: false })
  return (
    <section className="border-t border-line pt-5">
      <h3 className="mb-2 font-semibold">{t('nc.timeline')}</h3>
      {isLoading ? <p className="text-muted">{t('common.loading')}</p> : data.length === 0 ? <p className="text-muted">{t('nc.timelineNone')}</p> : (
        <ul>{data.map((e) => <li key={e.id} className="flex justify-between gap-3 border-t border-line py-1.5"><span>{e.changes_summary}</span><span className="num text-muted">{e.user_nom ? `${e.user_nom} · ` : ''}{fmtDate(e.timestamp_utc)}</span></li>)}</ul>
      )}
    </section>
  )
}
