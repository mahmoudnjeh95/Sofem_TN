import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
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
import { api } from '../../lib/api'
import { addDays, isoToday } from '../../lib/dates'
import { useOrdres } from '../../lib/queries'
import { barLayout, groupLanes, parseStamp } from './ganttLogic'
import { DateInput } from '../../components/DateInput'
import { usePhone } from '../../lib/useMediaQuery'
import { fmtDate } from '../../lib/format'

type Slot = { id: number; type: string; titre?: string | null; priorite?: string; of_id?: number | null; of_numero?: string | null; produit_nom?: string | null; machine_id?: number | null; machine_nom?: string | null; operateur_id?: number | null; operateur_nom?: string | null; operateur_prenom?: string | null; date_debut: string; date_fin: string; statut: string; progression?: number | null; notes?: string | null }
type Machine = { id: number; code: string; nom: string }
type Op = { id: number; nom: string; prenom: string }
type F = { type: string; titre: string; priorite: string; of: number | null; machine: number | null; op: number | null; start: string; end: string; statut: string; progress: string; notes: string }
const TYPES = ['PRODUCTION', 'MAINTENANCE', 'LIVRAISON', 'ACHAT', 'QUALITE', 'AUTRE']
const PRIORITIES = ['BASSE', 'NORMALE', 'HAUTE', 'URGENTE']
const STATUSES = ['PLANIFIE', 'EN_COURS', 'TERMINE', 'ANNULE']
const BAR_TONE: Record<string, string> = { PRODUCTION: 'bg-accent-bg text-accent border-accent', MAINTENANCE: 'bg-warning-bg text-warning border-warning', LIVRAISON: 'bg-success-bg text-success border-success', ACHAT: 'bg-info-bg text-info border-info', QUALITE: 'bg-danger-bg text-danger border-danger', AUTRE: 'bg-surface-3 text-fg border-line' }
const FORM = 'pl-form'
const pad = (n: number) => String(n).padStart(2, '0')
const local = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
const stamp = (s: string) => local(parseStamp(s))
const empty = (): F => ({ type: 'PRODUCTION', titre: '', priorite: 'NORMALE', of: null, machine: null, op: null, start: '', end: '', statut: 'PLANIFIE', progress: '', notes: '' })
const fromSlot = (s: Slot): F => ({ type: s.type, titre: s.titre ?? '', priorite: s.priorite ?? 'NORMALE', of: s.of_id ?? null, machine: s.machine_id ?? null, op: s.operateur_id ?? null, start: stamp(s.date_debut), end: stamp(s.date_fin), statut: s.statut, progress: s.progression == null ? '' : String(s.progression), notes: s.notes ?? '' })
const nameOf = (s: Slot, typeName: string) => s.titre || s.of_numero || typeName

/** Bars that overlap on screen go on separate rows, so none hides another. */
function rowsOf(items: Slot[], from: string, days: number) {
  const ends: number[] = []
  const row = new Map<number, number>()
  const bars = items.map((s) => ({ id: s.id, ...barLayout(s, from, days)! })).sort((a, b) => a.left - b.left)
  for (const b of bars) {
    let i = ends.findIndex((end) => end <= b.left + 1e-6)
    if (i < 0) i = ends.length
    ends[i] = b.left + b.width
    row.set(b.id, i)
  }
  return { row, count: ends.length }
}

export function PlanningPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['planning'], queryFn: () => api<Slot[]>('/api/planning') })
  const { data: ofs = [], isLoading: ofsLoading } = useOrdres()
  const { data: machines = [], isLoading: machinesLoading } = useQuery({ queryKey: ['machines'], queryFn: () => api<Machine[]>('/api/machines') })
  const { data: ops = [], isLoading: opsLoading } = useQuery({ queryKey: ['operateurs'], queryFn: () => api<Op[]>('/api/operateurs') })
  // Phones open on the list: the timeline needs a wide screen (it still scrolls sideways when chosen).
  const phone = usePhone()
  const [chosenView, setView] = useState<'timeline' | 'list' | null>(null)
  const view = chosenView ?? (phone ? 'list' : 'timeline')
  const [from, setFrom] = useState(isoToday())
  const [days, setDays] = useState(14)
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<Slot | null>(null)
  const [f, setF] = useState<F>(empty())
  const [touched, setTouched] = useState({ titre: false, end: false })
  const [err, setErr] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['planning'] })

  const ofOptions = useMemo(() => ofs.map((o) => ({ value: o.id, label: o.produit_nom ? `${o.numero} · ${o.produit_nom}` : o.numero, keywords: [o.produit_nom ?? ''] })), [ofs])
  const machineOptions = useMemo(() => machines.map((m) => ({ value: m.id, label: m.nom, hint: m.code, keywords: [m.code] })), [machines])
  const opOptions = useMemo(() => ops.map((o) => ({ value: o.id, label: `${o.prenom} ${o.nom}` })), [ops])
  const typeOptions = TYPES.map((v) => ({ value: v, label: t(`pl.type.${v}`) }))
  const label = (x: Slot) => nameOf(x, t(`pl.type.${x.type}`, { defaultValue: x.type }))
  const prioOptions = PRIORITIES.map((v) => ({ value: v, label: t(`status.priorite.${v}`) }))
  const statusOptions = STATUSES.map((v) => ({ value: v, label: t(`status.plan.${v}`) }))
  const slots = useMemo(() => data ?? [], [data])
  const lanes = useMemo(() => groupLanes(slots.filter((s) => s.statut !== 'ANNULE' && barLayout(s, from, days))), [slots, from, days])

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { type: f.type, priorite: f.priorite, date_debut: f.start, date_fin: f.end, statut: f.statut }
      if (f.titre.trim()) body.titre = f.titre.trim()
      if (f.of !== null) body.of_id = f.of
      if (f.machine !== null) body.machine_id = f.machine
      if (f.op !== null) body.operateur_id = f.op
      if (f.notes.trim()) body.notes = f.notes.trim()
      if (cur) {
        const p = parseNumber(f.progress); if (p !== undefined) body.progression = Math.round(p)
        return api(`/api/planning/${cur.id}`, { method: 'PUT', body })
      }
      return api('/api/planning', { method: 'POST', body })
    },
    onSuccess: refresh,
  })
  const openNew = (prefill: Partial<F> = {}) => { setCur(null); setF({ ...empty(), ...prefill }); setTouched({ titre: false, end: !!prefill.end }); setErr(''); setOpen(true) }
  // A click on a free spot of a machine row: that machine, that day, one 8-hour shift.
  const planAt = (e: React.MouseEvent<HTMLDivElement>, machine: number | null) => {
    if (e.target !== e.currentTarget) return
    const box = e.currentTarget.getBoundingClientRect()
    const i = Math.min(days - 1, Math.max(0, Math.floor(((e.clientX - box.left) / (box.width || 1)) * days)))
    const day = addDays(from, i)
    openNew({ machine, start: `${day}T08:00`, end: `${day}T16:00` })
  }
  const planned = new Set(slots.filter((s) => s.statut !== 'ANNULE').map((s) => s.of_id))
  const unplanned = data ? ofs.filter((o) => o.statut !== 'COMPLETED' && o.statut !== 'CANCELLED' && !planned.has(o.id)) : []
  const openRow = (s: Slot) => { setCur(s); setF(fromSlot(s)); setTouched({ titre: true, end: true }); setErr(''); setOpen(true) }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (!f.start || !f.end) return setErr(t('pl.datesRequired'))
    if (f.end <= f.start) return setErr(t('pl.endBeforeStart'))
    try { await save.mutateAsync(); setOpen(false) } catch (x) { setErr((x as Error).message) }
  }
  const pickOf = (id: number | null) => setF((s) => {
    const o = ofs.find((x) => x.id === id)
    return { ...s, of: id, titre: !touched.titre && o ? (o.produit_nom ? `${o.numero} · ${o.produit_nom}` : o.numero) : s.titre }
  })
  const setStart = (v: string) => setF((s) => {
    let end = s.end
    if (!touched.end && v) { const d = new Date(v); if (!Number.isNaN(d.getTime())) { d.setHours(d.getHours() + 8); end = local(d) } }
    return { ...s, start: v, end }
  })

  const columns: Col<Slot>[] = [
    { id: 'type', header: t('pl.type'), accessor: (s) => s.type, cell: (s) => t(`pl.type.${s.type}`, { defaultValue: s.type }) },
    { id: 'titre', header: t('pl.title'), accessor: (s) => label(s), cell: (s) => <span className="font-medium">{label(s)}</span> },
    { id: 'machine', header: t('pl.machine'), accessor: (s) => s.machine_nom },
    { id: 'op', header: t('pl.operator'), accessor: (s) => [s.operateur_prenom, s.operateur_nom].filter(Boolean).join(' ') },
    { id: 'start', header: t('pl.start'), accessor: (s) => s.date_debut, cell: (s) => fmtDate(s.date_debut, true) },
    { id: 'end', header: t('pl.end'), accessor: (s) => s.date_fin, cell: (s) => fmtDate(s.date_fin, true) },
    { id: 'prio', header: t('pl.priority'), accessor: (s) => s.priorite, cell: (s) => <StatusBadge kind="priorite" value={s.priorite} /> },
    { id: 'statut', header: t('pl.status'), accessor: (s) => s.statut, cell: (s) => <StatusBadge kind="plan" value={s.statut} /> },
    { id: 'prog', header: t('pl.progress'), numeric: true, accessor: (s) => Number(s.progression ?? 0) },
  ]
  const toggle = (v: 'timeline' | 'list', text: string) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded px-3 py-1.5 font-medium ${view === v ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}>{text}</button>
  const dayTicks = Array.from({ length: days }, (_, i) => addDays(from, i))
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.planning')} actions={<div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label={t('pl.viewLabel')} className="inline-flex rounded-md border border-line p-0.5">{toggle('timeline', t('pl.viewTimeline'))}{toggle('list', t('pl.viewList'))}</div>
        <button type="button" onClick={() => openNew()} className="inline-flex items-center gap-2 rounded-md whitespace-nowrap bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('pl.new')}</button>
      </div>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : view === 'list' ? (
        <DataTable id="planning" rows={slots} columns={columns} getRowId={(s) => s.id} loading={isLoading} onRowClick={openRow} exportName="planning"
          facets={[{ id: 'type', label: t('pl.filterType'), accessor: (s) => s.type, format: (v) => t(`pl.type.${v}`, { defaultValue: String(v) }) }, { id: 'statut', label: t('pl.filterStatus'), accessor: (s) => s.statut, format: (v) => t(`status.plan.${v}`, { defaultValue: String(v) }) }]} />
      ) : (
        <section className="rounded-xl border border-line bg-surface p-4">
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <button type="button" aria-label={t('pl.prev')} title={t('pl.prev')} onClick={() => setFrom(addDays(from, -days))} className="rounded-md border border-line p-2 hover:border-accent"><ChevronLeft size={16} /></button>
            <button type="button" aria-label={t('pl.next')} title={t('pl.next')} onClick={() => setFrom(addDays(from, days))} className="rounded-md border border-line p-2 hover:border-accent"><ChevronRight size={16} /></button>
            <Field label={t('pl.from')} htmlFor="pl-from"><DateInput id="pl-from" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className={inputCls} /></Field>
            <div className="inline-flex rounded-md border border-line p-0.5">{[7, 14, 30].map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`rounded px-3 py-1.5 font-medium ${days === d ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}>{t(`pl.days${d}`)}</button>)}</div>
          </div>
          {isLoading ? <p className="text-muted">{t('common.loading')}</p> : lanes.length === 0 ? <p className="text-muted">{t('pl.empty')}</p> : (
            <div className="overflow-x-auto"><div className="min-w-[720px]">
              <div className="ms-40 flex border-b border-line text-xs text-muted" aria-hidden>{dayTicks.map((d) => <div key={d} className="flex-1 border-s border-line px-0.5 py-1 num">{d.slice(8)}</div>)}</div>
              {lanes.map((lane) => (
                <div key={lane.name ?? '_none'} className="flex border-b border-line">
                  <div className="w-40 shrink-0 py-2 pe-2 font-medium">{lane.name ?? t('pl.noMachine')}</div>
                  <div className="relative flex-1 cursor-copy" title={t('pl.clickToPlan')} onClick={(e) => planAt(e, machines.find((m) => m.nom === lane.name)?.id ?? null)} style={{ minHeight: `${Math.max(2, rowsOf(lane.items, from, days).count) * 1.6 + 0.35}rem` }}>
                    {lane.items.map((s) => {
                      const b = barLayout(s, from, days)!
                      return (
                        <button key={s.id} type="button" onClick={() => openRow(s)} title={`${label(s)}${b.clippedStart ? ` — ${t('pl.clippedStart')}` : ''}${b.clippedEnd ? ` — ${t('pl.clippedEnd')}` : ''}`} aria-label={label(s)}
                          style={{ left: `${b.left}%`, width: `${b.width}%`, top: `${rowsOf(lane.items, from, days).row.get(s.id)! * 1.6 + 0.25}rem` }}
                          className={`absolute h-6 overflow-hidden whitespace-nowrap rounded border-s-4 px-1.5 text-start text-xs font-medium ${BAR_TONE[s.type] ?? BAR_TONE.AUTRE} ${b.clippedStart ? 'rounded-s-none' : ''} ${b.clippedEnd ? 'rounded-e-none' : ''}`}>{label(s)}</button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div></div>
          )}
        </section>
      )}
      {unplanned.length > 0 && !error && (
        <section aria-label={t('pl.unplanned')} className="rounded-xl border border-line bg-surface p-4">
          <h2 className="mb-2 font-semibold">{t('pl.unplanned')} <span className="num text-sm font-normal text-muted">({unplanned.length})</span></h2>
          <ul className="flex flex-wrap gap-2">
            {unplanned.slice(0, 30).map((o) => {
              const name = o.produit_nom ? `${o.numero} · ${o.produit_nom}` : o.numero
              return <li key={o.id}><button type="button" onClick={() => openNew({ of: o.id, titre: name })} aria-label={t('pl.planOf', { numero: o.numero })} className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent">{name}</button></li>
            })}
          </ul>
        </section>
      )}
      <Drawer open={open} onOpenChange={setOpen} title={cur ? label(cur) : t('pl.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <div className="space-y-8">
            <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
              <Field label={t('pl.type')} htmlFor="p-type"><SmartSelect id="p-type" options={typeOptions} value={f.type} onChange={(v) => setF((s) => ({ ...s, type: v === null ? 'PRODUCTION' : String(v) }))} /></Field>
              <Field label={t('pl.priority')} htmlFor="p-prio"><SmartSelect id="p-prio" options={prioOptions} value={f.priorite} onChange={(v) => setF((s) => ({ ...s, priorite: v === null ? 'NORMALE' : String(v) }))} /></Field>
              {f.type === 'PRODUCTION' && <Field label={t('pl.of')} htmlFor="p-of" className="sm:col-span-2"><SmartSelect id="p-of" options={ofOptions} value={f.of} clearable loading={ofsLoading} onChange={(v) => pickOf(v === null ? null : Number(v))} /></Field>}
              <Field label={t('pl.title')} htmlFor="p-titre" className="sm:col-span-2"><input id="p-titre" value={f.titre} onChange={(e) => { setTouched((s) => ({ ...s, titre: true })); setF((s) => ({ ...s, titre: e.target.value })) }} className={inputCls} /></Field>
              <Field label={t('pl.machine')} htmlFor="p-machine"><SmartSelect id="p-machine" options={machineOptions} value={f.machine} clearable loading={machinesLoading} onChange={(v) => setF((s) => ({ ...s, machine: v === null ? null : Number(v) }))} /></Field>
              <Field label={t('pl.operator')} htmlFor="p-op"><SmartSelect id="p-op" options={opOptions} value={f.op} clearable loading={opsLoading} onChange={(v) => setF((s) => ({ ...s, op: v === null ? null : Number(v) }))} /></Field>
              <Field label={t('pl.start')} htmlFor="p-start"><input id="p-start" type="datetime-local" value={f.start} onChange={(e) => setStart(e.target.value)} className={inputCls} /></Field>
              <Field label={t('pl.end')} htmlFor="p-end"><input id="p-end" type="datetime-local" value={f.end} onChange={(e) => { setTouched((s) => ({ ...s, end: true })); setF((s) => ({ ...s, end: e.target.value })) }} className={inputCls} /></Field>
              {cur && <Field label={t('pl.status')} htmlFor="p-statut"><SmartSelect id="p-statut" options={statusOptions} value={f.statut} onChange={(v) => setF((s) => ({ ...s, statut: v === null ? 'PLANIFIE' : String(v) }))} /></Field>}
              {cur && <Field label={t('pl.progress')} htmlFor="p-prog"><input id="p-prog" inputMode="numeric" value={f.progress} onChange={(e) => setF((s) => ({ ...s, progress: e.target.value }))} className={`${inputCls} num`} /></Field>}
              <Field label={t('pl.notes')} htmlFor="p-notes" className="sm:col-span-2"><textarea id="p-notes" rows={2} value={f.notes} onChange={(e) => setF((s) => ({ ...s, notes: e.target.value }))} className={inputCls} /></Field>
              {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            </form>
            {cur && <Remove slot={cur} onDone={() => { refresh(); setOpen(false) }} />}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function Remove({ slot, onDone }: { slot: Slot; onDone: () => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [err, setErr] = useState('')
  const del = useMutation({ mutationFn: () => api(`/api/planning/${slot.id}`, { method: 'DELETE' }) })
  async function run() { setErr(''); try { await del.mutateAsync(); onDone() } catch (x) { setErr((x as Error).message) } }
  return (
    <section className="border-t border-line pt-5">
      {!step ? <button type="button" onClick={() => setStep(true)} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('pl.delete')}</button> : (
        <div className="space-y-3">
          {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
          <div className="flex gap-3"><button type="button" onClick={() => { setStep(false); setErr('') }} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="button" onClick={run} disabled={del.isPending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('pl.deleteConfirm')}</button></div>
        </div>
      )}
    </section>
  )
}
