import { useMemo, useState } from 'react'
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
import { api } from '../../lib/api'
import { optionsFrom } from '../../lib/options'
import { DateInput } from '../../components/DateInput'
import { fmtDate } from '../../lib/format'
import { hoursLeft, isHoursDue } from './maintenanceDue'
import { Link } from 'react-router-dom'

type Machine = { id: number; code: string; nom: string; type?: string | null; atelier?: string | null; marque?: string | null; modele?: string | null; numero_serie?: string | null; statut: string; date_acquisition?: string | null; notes?: string | null; compteur_heures?: number | string | null; heures_base?: number | string | null; heures_auto?: number | string | null; intervalle_heures?: number | string | null; dernier_entretien_heures?: number | string | null; historique_maintenance?: { id: number; numero?: string; type?: string; statut?: string; created_at?: string; technicien_nom?: string | null }[] }
type F = { code: string; nom: string; type: string; atelier: string; marque: string; modele: string; serie: string; statut: string; date: string; notes: string }
const STATUSES = ['OPERATIONNELLE', 'EN_MAINTENANCE', 'EN_PANNE', 'ARRETEE']
const WORKSHOPS = ['Atelier A', 'Atelier B', 'Atelier C']
const FORM = 'mch-form'
const empty = (): F => ({ code: '', nom: '', type: '', atelier: '', marque: '', modele: '', serie: '', statut: 'OPERATIONNELLE', date: '', notes: '' })
const fromMachine = (m: Machine): F => ({ code: m.code, nom: m.nom, type: m.type ?? '', atelier: m.atelier ?? '', marque: m.marque ?? '', modele: m.modele ?? '', serie: m.numero_serie ?? '', statut: m.statut, date: (m.date_acquisition ?? '').slice(0, 10), notes: m.notes ?? '' })

export function MachinesPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['machines'], queryFn: () => api<Machine[]>('/api/machines') })
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<Machine | null>(null)
  const [f, setF] = useState<F>(empty())
  const [err, setErr] = useState('')
  const [nameErr, setNameErr] = useState('')
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const detail = useQuery({ queryKey: ['machines', cur?.id], queryFn: () => api<Machine>(`/api/machines/${cur!.id}`), enabled: open && !!cur })
  const refresh = () => qc.invalidateQueries({ queryKey: ['machines'] })

  const types = useMemo(() => optionsFrom((data ?? []).map((m) => m.type), f.type ? [f.type] : []), [data, f.type])
  const workshops = useMemo(() => optionsFrom((data ?? []).map((m) => m.atelier), [...WORKSHOPS, ...(f.atelier ? [f.atelier] : [])]), [data, f.atelier])
  const statusOptions = STATUSES.map((v) => ({ value: v, label: t(`status.machine.${v}`) }))

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { nom: f.nom.trim(), statut: f.statut }
      const opt: [string, string][] = [['type', f.type], ['atelier', f.atelier], ['marque', f.marque.trim()], ['modele', f.modele.trim()], ['numero_serie', f.serie.trim()], ['date_acquisition', f.date], ['notes', f.notes.trim()]]
      for (const [k, v] of opt) if (v) body[k] = v
      if (!cur && f.code.trim()) body.code = f.code.trim()
      return api(cur ? `/api/machines/${cur.id}` : '/api/machines', { method: cur ? 'PUT' : 'POST', body })
    },
    onSuccess: refresh,
  })
  const openNew = () => { setCur(null); setF(empty()); setErr(''); setNameErr(''); setOpen(true) }
  const openRow = (m: Machine) => { setCur(m); setF(fromMachine(m)); setErr(''); setNameErr(''); setOpen(true) }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (!f.nom.trim()) return setNameErr(t('mch.nameRequired'))
    setNameErr('')
    try { await save.mutateAsync(); setOpen(false) } catch (x) { setErr((x as Error).message) }
  }
  const columns: Col<Machine>[] = [
    { id: 'code', header: t('mch.code'), accessor: (m) => m.code },
    { id: 'nom', header: t('mch.name'), accessor: (m) => m.nom, cell: (m) => <span className="font-medium">{m.nom}</span> },
    { id: 'type', header: t('mch.type'), accessor: (m) => m.type },
    { id: 'atelier', header: t('mch.workshop'), accessor: (m) => m.atelier },
    { id: 'bm', header: t('mch.brandModel'), accessor: (m) => [m.marque, m.modele].filter(Boolean).join(' ') },
    { id: 'heures', header: t('mch.hours'), accessor: (m) => Number(m.compteur_heures ?? 0), cell: (m) => { const h = hoursLeft(m); return <span className="num">{Number(m.compteur_heures ?? 0)} h{Number(m.heures_auto ?? 0) > 0 && <span className="ms-1 text-xs text-muted">({t('mch.hours.autoShort', { n: Number(m.heures_auto) })})</span>}{isHoursDue(h) && <span className={`ms-2 rounded-full px-2 py-0.5 text-xs font-semibold ${h! < 0 ? 'bg-danger-bg text-danger' : 'bg-warning-bg text-warning'}`}>{h! < 0 ? t('mch.hours.overdue', { n: -h! }) : t('mch.hours.soon', { n: h })}</span>}</span> } },
    { id: 'statut', header: t('mch.status'), accessor: (m) => m.statut, cell: (m) => <StatusBadge kind="machine" value={m.statut} /> },
  ]
  const statusLabel = (v: string | number) => t(`status.machine.${v}`, { defaultValue: String(v) })
  return (
    <div>
      <PageHeader title={t('nav.i.machines')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('mch.new')}</button>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="machines" empty={{ text: t('empty.machines'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.machines')}</button> }} rows={data ?? []} columns={columns} getRowId={(m) => m.id} loading={isLoading} onRowClick={openRow} exportName="machines"
          facets={[{ id: 'statut', label: t('mch.filterStatus'), accessor: (m) => m.statut, format: statusLabel }, { id: 'atelier', label: t('mch.filterWorkshop'), accessor: (m) => m.atelier }, { id: 'type', label: t('mch.filterType'), accessor: (m) => m.type }]} />
      )}
      <Drawer open={open} onOpenChange={setOpen} title={cur ? cur.nom : t('mch.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <div className="space-y-8">
            <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
              {!cur && <Field label={t('mch.code')} htmlFor="mc-code"><input id="mc-code" value={f.code} onChange={(e) => set('code', e.target.value)} className={inputCls} placeholder={t('mch.codeHint')} /></Field>}
              <Field label={t('mch.name')} htmlFor="mc-nom" className={cur ? 'sm:col-span-2' : ''}><input id="mc-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} autoFocus />{nameErr && <p className="mt-1 text-sm text-danger">{nameErr}</p>}</Field>
              <Field label={t('mch.type')} htmlFor="mc-type"><SmartSelect id="mc-type" options={types} value={f.type || null} clearable onChange={(v) => set('type', v === null ? '' : String(v))} onCreate={(x) => set('type', x)} /></Field>
              <Field label={t('mch.workshop')} htmlFor="mc-atelier"><SmartSelect id="mc-atelier" options={workshops} value={f.atelier || null} clearable onChange={(v) => set('atelier', v === null ? '' : String(v))} onCreate={(x) => set('atelier', x)} /></Field>
              <Field label={t('mch.brand')} htmlFor="mc-marque"><input id="mc-marque" value={f.marque} onChange={(e) => set('marque', e.target.value)} className={inputCls} /></Field>
              <Field label={t('mch.model')} htmlFor="mc-modele"><input id="mc-modele" value={f.modele} onChange={(e) => set('modele', e.target.value)} className={inputCls} /></Field>
              <Field label={t('mch.serial')} htmlFor="mc-serie"><input id="mc-serie" value={f.serie} onChange={(e) => set('serie', e.target.value)} className={inputCls} /></Field>
              <Field label={t('mch.status')} htmlFor="mc-statut"><SmartSelect id="mc-statut" options={statusOptions} value={f.statut} onChange={(v) => set('statut', v === null ? 'OPERATIONNELLE' : String(v))} /></Field>
              <Field label={t('mch.acquired')} htmlFor="mc-date"><DateInput id="mc-date" value={f.date} onChange={(e) => set('date', e.target.value)} className={inputCls} /></Field>
              <Field label={t('mch.notes')} htmlFor="mc-notes" className="sm:col-span-2"><textarea id="mc-notes" rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} className={inputCls} /></Field>
              {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            </form>
            {cur && (
              <section className="border-t border-line pt-5">
                <h3 className="mb-2 font-semibold">{t('mch.history')}</h3>
                {(detail.data?.historique_maintenance ?? []).length === 0 ? <p className="text-muted">{t('mch.historyNone')}</p> : (
                  <ul>{detail.data!.historique_maintenance!.map((h) => <li key={h.id} className="flex justify-between gap-3 border-t border-line py-1.5"><span className="num font-medium">{h.numero}</span><span>{h.type}</span><span className="text-muted">{h.technicien_nom}</span><span className="num text-muted">{fmtDate(h.created_at)}</span></li>)}</ul>
                )}
              </section>
            )}
            {cur && <Link to={`/production/maintenance?machine=${cur.id}`} className="inline-block rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('mch.newMaintenance')}</Link>}
            {cur && <HoursPanel machine={detail.data ?? cur} onDone={refresh} />}
            {cur && <Deactivate machine={cur} onDone={() => { refresh(); setOpen(false) }} />}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function Deactivate({ machine, onDone }: { machine: Machine; onDone: () => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const del = useMutation({ mutationFn: () => api(`/api/machines/${machine.id}`, { method: 'DELETE', body: reason.trim() ? { reason: reason.trim() } : {} }) })
  async function run() { setErr(''); try { await del.mutateAsync(); onDone() } catch (x) { setErr((x as Error).message) } }
  return (
    <section className="border-t border-line pt-5">
      {!step ? <button type="button" onClick={() => setStep(true)} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('mch.deactivate')}</button> : (
        <div className="space-y-3">
          <p className="font-medium">{t('mch.deactivateConfirm')}</p>
          <Field label={t('mch.deactivateReason')} htmlFor="mc-reason"><input id="mc-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          <div className="flex gap-3"><button type="button" onClick={() => { setStep(false); setErr('') }} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="button" onClick={run} disabled={del.isPending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('mch.deactivateOk')}</button></div>
        </div>
      )}
    </section>
  )
}

function HoursPanel({ machine, onDone }: { machine: Machine; onDone: () => void }) {
  const { t } = useT()
  const [counter, setCounter] = useState(String(machine.compteur_heures ?? 0))
  const auto = Number(machine.heures_auto ?? 0)
  const base = Number(machine.heures_base ?? machine.compteur_heures ?? 0)
  const [interval, setIntervalH] = useState(machine.intervalle_heures ? String(machine.intervalle_heures) : '')
  const [err, setErr] = useState('')
  const left = hoursLeft(machine)
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api(`/api/machines/${machine.id}/heures`, { method: 'PUT', body }),
    onSuccess: () => { setErr(''); onDone() },
    onError: (e) => setErr(e instanceof Error ? e.message : String(e)),
  })
  // The counter is sent only when edited: an untouched field must not recalibrate (and absorb the auto hours).
  const values = () => ({ ...(counter !== String(machine.compteur_heures ?? 0) ? { compteur_heures: Number(counter.replace(',', '.')) || 0 } : {}), intervalle_heures: Number(interval.replace(',', '.')) || 0 })
  return (
    <section className="border-t border-line pt-5" aria-label={t('mch.hours.title')}>
      <h3 className="mb-2 font-semibold">{t('mch.hours.title')}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('mch.hours.counter')} htmlFor="mc-compteur"><input id="mc-compteur" inputMode="decimal" value={counter} onChange={(e) => setCounter(e.target.value)} className={inputCls} /></Field>
        <Field label={t('mch.hours.interval')} htmlFor="mc-intervalle"><input id="mc-intervalle" inputMode="decimal" value={interval} onChange={(e) => setIntervalH(e.target.value)} className={inputCls} placeholder={t('mch.hours.intervalHint')} /></Field>
      </div>
      <p className="mt-2 text-sm text-muted">{t('mch.hours.breakdown', { base, auto })}</p>
      {left !== null && <p className={`mt-2 text-sm ${left < 0 ? 'text-danger' : 'text-muted'}`}>{left < 0 ? t('mch.hours.overdue', { n: -left }) : t('mch.hours.left', { n: left })}</p>}
      {err && <p role="alert" className="mt-2 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={save.isPending} onClick={() => save.mutate(values())} className="rounded-md border border-line px-3 py-1.5 text-sm font-medium hover:border-accent">{t('mch.hours.save')}</button>
        <button type="button" disabled={save.isPending} onClick={() => save.mutate({ ...values(), entretien_fait: true })} className="rounded-md border border-line px-3 py-1.5 text-sm font-medium hover:border-accent">{t('mch.hours.serviced')}</button>
      </div>
    </section>
  )
}
