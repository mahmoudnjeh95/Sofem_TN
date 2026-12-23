import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useMemo, useState } from 'react'
import { Stat, StatGrid } from '../../components/Stat'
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
import { parseNumber } from '../../components/line-grid/gridLogic'
import { ApiError, api } from '../../lib/api'
import { DateInput } from '../../components/DateInput'
import { fmtDate } from '../../lib/format'
import { hoursLeft, isDue, isHoursDue, preventiveDueIn } from './maintenanceDue'
import { useSearchParams } from 'react-router-dom'

type OM = { id: number; om_numero: string; titre: string; type_maintenance?: string; priorite?: string; statut: string; machine_id: number; machine_nom?: string | null; technicien_id?: number | null; technicien_nom?: string | null; technicien_prenom?: string | null; date_planifiee?: string | null; duree_estimee?: number; cout_estime?: number; cout_reel?: number | null; description?: string | null }
type Machine = { id: number; code: string; nom: string; atelier?: string | null; compteur_heures?: number | string | null; intervalle_heures?: number | string | null; dernier_entretien_heures?: number | string | null }
type Op = { id: number; nom: string; prenom: string; role?: string | null }
type Stats = { total: number; en_cours: number; planifies: number; urgences: number }
type F = { titre: string; machine: number | null; type: string; priorite: string; statut: string; tech: number | null; date: string; duree: string; desc: string; cost: string; real: string }
const TYPES = ['CORRECTIVE', 'PREVENTIVE', 'URGENCE']
const PRIORITIES = ['BASSE', 'NORMAL', 'HAUTE', 'URGENT']
const STATUSES = ['PLANIFIE', 'EN_COURS', 'TERMINE']
const FORM = 'mnt-form'
const empty = (): F => ({ titre: '', machine: null, type: 'CORRECTIVE', priorite: 'NORMAL', statut: 'PLANIFIE', tech: null, date: '', duree: '60', desc: '', cost: '', real: '' })
const fromOM = (o: OM): F => ({ titre: o.titre, machine: o.machine_id, type: o.type_maintenance ?? 'CORRECTIVE', priorite: o.priorite ?? 'NORMAL', statut: o.statut, tech: o.technicien_id ?? null, date: (o.date_planifiee ?? '').slice(0, 10), duree: String(o.duree_estimee ?? 0), desc: o.description ?? '', cost: o.cout_estime ? String(o.cout_estime) : '', real: o.cout_reel ? String(o.cout_reel) : '' })

export function MaintenancePage() {
  const { t } = useT()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['maintenance'], queryFn: async () => { const r = await api<OM[] | { data?: OM[] }>('/api/maintenance'); return Array.isArray(r) ? r : (r.data ?? []) } })
  const { data: stats } = useQuery({ queryKey: ['maintenance', 'stats'], queryFn: () => api<Stats>('/api/maintenance/stats/overview'), retry: false })
  const { data: machines = [], isLoading: machinesLoading } = useQuery({ queryKey: ['machines'], queryFn: () => api<Machine[]>('/api/machines') })
  const { data: ops = [], isLoading: opsLoading } = useQuery({ queryKey: ['operateurs'], queryFn: () => api<Op[]>('/api/operateurs') })
  // "Create a maintenance order" on a machine arrives here with it chosen.
  const [params] = useSearchParams()
  const fromMachine = Number(params.get('machine')) || null
  const [open, setOpen] = useState(!!fromMachine)
  const [cur, setCur] = useState<OM | null>(null)
  const [f, setF] = useState<F>(() => (fromMachine ? { ...empty(), machine: fromMachine, type: 'PREVENTIVE' } : empty()))
  const [prioTouched, setPrioTouched] = useState(false)
  const [errs, setErrs] = useState({ titre: '', machine: '' })
  const [err, setErr] = useState('')
  const [conflict, setConflict] = useState<string[] | null>(null)
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const refresh = () => { qc.invalidateQueries({ queryKey: ['maintenance'] }); qc.invalidateQueries({ queryKey: ['machines'] }) }

  const machineOptions = useMemo(() => machines.map((m) => ({ value: m.id, label: m.nom, hint: m.code, group: m.atelier ?? undefined, keywords: [m.code] })), [machines])
  const techOptions = useMemo(() => ops.map((o) => ({ value: o.id, label: `${o.prenom} ${o.nom}`, group: t(`opr.role.${o.role ?? 'OPERATEUR'}`, { defaultValue: o.role ?? '' }) })), [ops, t])
  const typeOptions = TYPES.map((v) => ({ value: v, label: t(`mnt.type.${v}`) }))
  const prioOptions = PRIORITIES.map((v) => ({ value: v, label: t(`status.priorite.${v}`) }))
  const statusOptions = STATUSES.map((v) => ({ value: v, label: t(`status.maintenance.${v}`) }))
  const closed = cur?.statut === 'TERMINE' || cur?.statut === 'ANNULE'

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { type_maintenance: f.type, titre: f.titre.trim(), priorite: f.priorite, duree_estimee: Math.round(parseNumber(f.duree) ?? 0) }
      // A field emptied while editing is sent as null, or the old value would silently stay
      const optional = { description: f.desc.trim() || null, technicien_id: f.tech, date_planifiee: f.date || null }
      for (const [k, v] of Object.entries(optional)) if (v !== null || cur) body[k] = v
      const cost = parseNumber(f.cost); if (cost !== undefined) body.cout_estime = cost
      if (cur) {
        body.statut = f.statut
        const real = parseNumber(f.real); if (f.statut === 'TERMINE' && real !== undefined) body.cout_reel = real
        return api<{ warning?: string; of_conflicts?: { of_numero: string }[] }>(`/api/maintenance/${cur.id}`, { method: 'PUT', body })
      }
      body.machine_id = f.machine
      return api<{ warning?: string; of_conflicts?: { of_numero: string }[] }>('/api/maintenance', { method: 'POST', body })
    },
    onSuccess: refresh,
  })
  const openNew = () => { setCur(null); setF(empty()); setPrioTouched(false); setErrs({ titre: '', machine: '' }); setErr(''); setConflict(null); setOpen(true) }
  const openRow = (o: OM) => { setCur(o); setF(fromOM(o)); setPrioTouched(true); setErrs({ titre: '', machine: '' }); setErr(''); setConflict(null); setOpen(true) }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const titre = f.titre.trim() ? '' : t('mnt.titleRequired')
    const machine = cur || f.machine !== null ? '' : t('mnt.machineRequired')
    setErrs({ titre, machine })
    if (titre || machine) return
    try {
      const r = await save.mutateAsync()
      if (r?.of_conflicts?.length) setConflict(r.of_conflicts.map((c) => c.of_numero)); else setOpen(false)
    } catch (x) { setErr((x as Error).message) }
  }
  const tech = (o: OM) => [o.technicien_prenom, o.technicien_nom].filter(Boolean).join(' ')
  const columns: Col<OM>[] = [
    { id: 'num', header: t('mnt.number'), accessor: (o) => o.om_numero },
    { id: 'titre', header: t('mnt.title'), accessor: (o) => o.titre, cell: (o) => <span className="font-medium">{o.titre}</span> },
    { id: 'machine', header: t('mnt.machine'), accessor: (o) => o.machine_nom },
    { id: 'type', header: t('mnt.type'), accessor: (o) => o.type_maintenance, cell: (o) => t(`mnt.type.${o.type_maintenance}`, { defaultValue: o.type_maintenance ?? '' }) },
    { id: 'prio', header: t('mnt.priority'), accessor: (o) => o.priorite, cell: (o) => <StatusBadge kind="priorite" value={o.priorite} /> },
    { id: 'statut', header: t('mnt.status'), accessor: (o) => o.statut, cell: (o) => <StatusBadge kind="maintenance" value={o.statut} /> },
    { id: 'tech', header: t('mnt.tech'), accessor: tech },
    { id: 'date', header: t('mnt.date'), accessor: (o) => o.date_planifiee, cell: (o) => { const d = preventiveDueIn(o); return <span>{fmtDate(o.date_planifiee)}{isDue(d) && <span className={`ms-2 rounded-full px-2 py-0.5 text-xs font-semibold ${d! < 0 ? 'bg-danger-bg text-danger' : 'bg-warning-bg text-warning'}`}>{d! < 0 ? t('mnt.due.overdue', { n: -d! }) : d === 0 ? t('mnt.due.today') : t('mnt.due.soon', { n: d })}</span>}</span> } },
  ]
  const dues = (data ?? []).map((o) => preventiveDueIn(o)).filter(isDue) as number[]
  const dueLate = dues.filter((d) => d < 0).length
  const hourDues = machines.map((m) => hoursLeft(m)).filter(isHoursDue) as number[]
  const hourLate = hourDues.filter((h) => h < 0).length
  const kpis: [string, string, number | undefined][] = [['total', t('mnt.kpi.total'), stats?.total], ['running', t('mnt.kpi.running'), stats?.en_cours], ['planned', t('mnt.kpi.planned'), stats?.planifies], ['urgent', t('mnt.kpi.urgent'), stats?.urgences]]
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.maintenance')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('mnt.new')}</button>} />
      {stats && <StatGrid>{kpis.map(([k, l, v]) => <Stat key={k} testId={`kpi-${k}`} label={l} value={Number(v) || 0} tone={k === 'urgent' ? 'danger' : undefined} />)}</StatGrid>}
      {dues.length > 0 && <p role="status" className="rounded-md bg-warning-bg px-4 py-3 font-medium text-warning">{t('mnt.due.banner', { late: dueLate, soon: dues.length - dueLate })}</p>}
      {hourDues.length > 0 && <p role="status" data-testid="hours-banner" className="rounded-md bg-warning-bg px-4 py-3 font-medium text-warning">{t('mnt.due.hoursBanner', { late: hourLate, soon: hourDues.length - hourLate })}</p>}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="maintenance" empty={{ text: t('empty.maintenance'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.maintenance')}</button> }} rows={data ?? []} columns={columns} getRowId={(o) => o.id} loading={isLoading} onRowClick={openRow} exportName="maintenance"
          facets={[{ id: 'statut', label: t('mnt.filterStatus'), accessor: (o) => o.statut, format: (v) => t(`status.maintenance.${v}`, { defaultValue: String(v) }) }, { id: 'type', label: t('mnt.filterType'), accessor: (o) => o.type_maintenance, format: (v) => t(`mnt.type.${v}`, { defaultValue: String(v) }) }, { id: 'prio', label: t('mnt.filterPriority'), accessor: (o) => o.priorite, format: (v) => t(`status.priorite.${v}`, { defaultValue: String(v) }) }]} />
      )}
      <Drawer open={open} onOpenChange={setOpen} title={cur ? `${cur.om_numero} — ${cur.titre}` : t('mnt.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending || !!conflict} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <div className="space-y-8">
            {conflict && (
              <div role="alert" className="rounded-md bg-warning-bg px-4 py-3 text-warning">
                <p className="font-medium">{t('mnt.conflict', { n: conflict.length })}</p>
                <p>{conflict.join(', ')}</p>
                <button type="button" onClick={() => setOpen(false)} className="mt-2 rounded-md border border-warning px-3 py-1.5 font-medium">{t('mnt.conflictClose')}</button>
              </div>
            )}
            <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
              <Field label={t('mnt.title')} htmlFor="mt-titre" className="sm:col-span-2"><input id="mt-titre" value={f.titre} onChange={(e) => set('titre', e.target.value)} className={inputCls} autoFocus />{errs.titre && <p className="mt-1 text-sm text-danger">{errs.titre}</p>}</Field>
              <Field label={t('mnt.machine')} htmlFor="mt-machine">
                {cur ? <input id="mt-machine" readOnly value={cur.machine_nom ?? ''} className={inputCls} /> : <SmartSelect id="mt-machine" options={machineOptions} value={f.machine} loading={machinesLoading} onChange={(v) => set('machine', v === null ? null : Number(v))} />}
                {errs.machine && <p className="mt-1 text-sm text-danger">{errs.machine}</p>}
              </Field>
              <Field label={t('mnt.type')} htmlFor="mt-type"><SmartSelect id="mt-type" options={typeOptions} value={f.type} onChange={(v) => { const type = v === null ? 'CORRECTIVE' : String(v); setF((s) => ({ ...s, type, priorite: prioTouched ? s.priorite : type === 'URGENCE' ? 'URGENT' : 'NORMAL' })) }} /></Field>
              <Field label={t('mnt.priority')} htmlFor="mt-prio"><SmartSelect id="mt-prio" options={prioOptions} value={f.priorite} onChange={(v) => { setPrioTouched(true); set('priorite', v === null ? 'NORMAL' : String(v)) }} /></Field>
              {cur && <Field label={t('mnt.status')} htmlFor="mt-statut"><SmartSelect id="mt-statut" options={statusOptions} value={f.statut} disabled={closed} onChange={(v) => set('statut', v === null ? 'PLANIFIE' : String(v))} /></Field>}
              <Field label={t('mnt.tech')} htmlFor="mt-tech"><SmartSelect id="mt-tech" options={techOptions} value={f.tech} clearable loading={opsLoading} placeholder={t('mnt.noTech')} onChange={(v) => set('tech', v === null ? null : Number(v))} /></Field>
              <Field label={t('mnt.date')} htmlFor="mt-date"><DateInput id="mt-date" value={f.date} onChange={(e) => set('date', e.target.value)} className={inputCls} /></Field>
              <Field label={t('mnt.duration')} htmlFor="mt-duree"><input id="mt-duree" inputMode="numeric" value={f.duree} onChange={(e) => set('duree', e.target.value)} className={`${inputCls} num`} /></Field>
              <Field label={t('mnt.estCost')} htmlFor="mt-cost"><input id="mt-cost" inputMode="decimal" value={f.cost} onChange={(e) => set('cost', e.target.value)} className={`${inputCls} num`} /></Field>
              {cur && f.statut === 'TERMINE' && <Field label={t('mnt.realCost')} htmlFor="mt-real"><input id="mt-real" inputMode="decimal" value={f.real} onChange={(e) => set('real', e.target.value)} className={`${inputCls} num`} /></Field>}
              <Field label={t('mnt.description')} htmlFor="mt-desc" className="sm:col-span-2"><textarea id="mt-desc" rows={3} value={f.desc} onChange={(e) => set('desc', e.target.value)} className={inputCls} /></Field>
              {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            </form>
            {cur && !closed && <Cancel om={cur} onDone={() => { refresh(); setOpen(false) }} />}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function Cancel({ om, onDone }: { om: OM; onDone: () => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const cancel = useMutation({ mutationFn: () => api(`/api/maintenance/${om.id}/cancel`, { method: 'PUT', body: { reason: reason.trim() } }) })
  async function run() {
    setErr('')
    if (!reason.trim()) return setErr(t('mnt.cancelNeed'))
    try { await cancel.mutateAsync(); onDone() } catch (x) { setErr(x instanceof ApiError ? x.message : (x as Error).message) }
  }
  return (
    <section className="border-t border-line pt-5">
      <button type="button" onClick={() => { setErr(''); setStep(true) }} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('mnt.cancel')}</button>
      <ConfirmDialog open={step} title={t('mnt.cancel')} message={t('mnt.cancelAsk')} confirmLabel={t('mnt.cancelConfirm')} confirmDisabled={cancel.isPending} onCancel={() => setStep(false)} onConfirm={() => void run()}>
        <Field label={t('mnt.cancelReason')} htmlFor="mt-reason"><input id="mt-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
        {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      </ConfirmDialog>
    </section>
  )
}
