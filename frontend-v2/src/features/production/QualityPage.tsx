import { useMemo, useState } from 'react'
import { Stat, StatGrid } from '../../components/Stat'
import { Link, useSearchParams } from 'react-router-dom'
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
import { api } from '../../lib/api'
import { isoToday } from '../../lib/dates'
import { useOrdres } from '../../lib/queries'
import { DateInput } from '../../components/DateInput'
import { fmtDate } from '../../lib/format'

type CQ = { id: number; cq_numero: string; of_id?: number | null; of_numero?: string | null; produit_nom?: string | null; type_controle?: string; operateur_id?: number | null; operateur_nom?: string | null; operateur_prenom?: string | null; date_control?: string; statut: string; quantite_conforme?: number; quantite_rebut?: number; notes?: string | null; [k: string]: unknown }
type Op = { id: number; nom: string; prenom: string }
type Stats = { total_controles: number; taux_conformite: number; nc_ouvertes: number; nc_critiques: number }
type F = { of: number | null; type: string; op: number | null; date: string; statut: string; checked: string; good: string; scrap: string; notes: string }
const TYPES = ['EN_COURS', 'FINAL', 'RECEPTION']
const STATUSES = ['EN_ATTENTE', 'EN_COURS', 'CONFORME', 'NON_CONFORME']
const FORM = 'qc-form'
const checkedOf = (c: CQ) => Number(c['quantite_controlée'] ?? 0)
const empty = (): F => ({ of: null, type: 'FINAL', op: null, date: isoToday(), statut: 'EN_ATTENTE', checked: '', good: '', scrap: '', notes: '' })
const fromCQ = (c: CQ): F => ({ of: c.of_id ?? null, type: c.type_controle ?? 'FINAL', op: c.operateur_id ?? null, date: (c.date_control ?? '').slice(0, 10), statut: c.statut, checked: String(checkedOf(c)), good: String(c.quantite_conforme ?? 0), scrap: String(c.quantite_rebut ?? 0), notes: c.notes ?? '' })

export function QualityPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['qualite', 'cq'], queryFn: () => api<CQ[]>('/api/qualite/controles') })
  const { data: stats } = useQuery({ queryKey: ['qualite', 'stats'], queryFn: () => api<Stats>('/api/qualite/stats'), retry: false })
  const { data: ofs = [], isLoading: ofsLoading } = useOrdres()
  const { data: ops = [], isLoading: opsLoading } = useQuery({ queryKey: ['operateurs'], queryFn: () => api<Op[]>('/api/operateurs') })
  // "Quality check" on a work order arrives here with the order (and its quantity) chosen.
  const [params] = useSearchParams()
  const fromOf = Number(params.get('of')) || null
  const [open, setOpen] = useState(!!fromOf)
  const [cur, setCur] = useState<CQ | null>(null)
  const [f, setF] = useState<F>(() => (fromOf ? { ...empty(), of: fromOf, type: 'FINAL', checked: params.get('qty') ?? '' } : empty()))
  const [touched, setTouched] = useState({ scrap: false, statut: false })
  const [err, setErr] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['qualite'] })

  const ofOptions = useMemo(() => ofs.map((o) => ({ value: o.id, label: o.produit_nom ? `${o.numero} · ${o.produit_nom}` : o.numero, keywords: [o.produit_nom ?? ''] })), [ofs])
  const opOptions = useMemo(() => ops.map((o) => ({ value: o.id, label: `${o.prenom} ${o.nom}` })), [ops])
  const typeOptions = TYPES.map((v) => ({ value: v, label: t(`qc.type.${v}`) }))
  const statusOptions = STATUSES.map((v) => ({ value: v, label: t(`status.cq.${v}`) }))

  /** Scrap = checked − conforming and the status follow the quantities until the person sets them by hand. */
  function setQty(patch: Partial<Pick<F, 'checked' | 'good' | 'scrap'>>) {
    setF((s) => {
      const n = { ...s, ...patch }
      const checked = parseNumber(n.checked), good = parseNumber(n.good) ?? 0
      if (!touched.scrap && !('scrap' in patch) && checked !== undefined) n.scrap = String(Math.max(0, Math.round((checked - good) * 1000) / 1000))
      const scrap = parseNumber(n.scrap) ?? 0
      if (!touched.statut && checked !== undefined && checked > 0) n.statut = scrap > 0 ? 'NON_CONFORME' : 'CONFORME'
      return n
    })
  }
  const save = useMutation({
    mutationFn: () => {
      const q = { quantite_controlee: parseNumber(f.checked) ?? 0, quantite_conforme: parseNumber(f.good) ?? 0, quantite_rebut: parseNumber(f.scrap) ?? 0 }
      if (cur) {
        const body: Record<string, unknown> = { statut: f.statut, ...q }
        if (f.notes.trim()) body.notes = f.notes.trim()
        return api(`/api/qualite/controles/${cur.id}`, { method: 'PUT', body })
      }
      const body: Record<string, unknown> = { type_controle: f.type, date_controle: f.date, statut: f.statut, ...q }
      if (f.of !== null) body.of_id = f.of
      if (f.op !== null) body.operateur_id = f.op
      if (f.notes.trim()) body.notes = f.notes.trim()
      return api('/api/qualite/controles', { method: 'POST', body })
    },
    onSuccess: refresh,
  })
  const openNew = () => { setCur(null); setF(empty()); setTouched({ scrap: false, statut: false }); setErr(''); setOpen(true) }
  const openRow = (c: CQ) => { setCur(c); setF(fromCQ(c)); setTouched({ scrap: true, statut: true }); setErr(''); setOpen(true) }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (!f.date) return setErr(t('qc.dateRequired'))
    if ((parseNumber(f.good) ?? 0) + (parseNumber(f.scrap) ?? 0) > (parseNumber(f.checked) ?? 0)) return setErr(t('qc.sum'))
    if (!cur && f.of === null) return setErr(t('qc.ofRequired'))
    try { await save.mutateAsync(); setOpen(false) } catch (x) { setErr((x as Error).message) }
  }
  const columns: Col<CQ>[] = [
    { id: 'num', header: t('qc.number'), accessor: (c) => c.cq_numero },
    { id: 'statut', header: t('qc.status'), accessor: (c) => c.statut, cell: (c) => <StatusBadge kind="cq" value={c.statut} /> },
    { id: 'of', header: t('qc.of'), accessor: (c) => c.of_numero },
    { id: 'prod', header: t('qc.product'), accessor: (c) => c.produit_nom },
    { id: 'type', header: t('qc.type'), accessor: (c) => c.type_controle, cell: (c) => t(`qc.type.${c.type_controle}`, { defaultValue: c.type_controle ?? '' }) },
    { id: 'op', header: t('qc.inspector'), accessor: (c) => [c.operateur_prenom, c.operateur_nom].filter(Boolean).join(' ') },
    { id: 'date', header: t('qc.date'), accessor: (c) => c.date_control, cell: (c) => fmtDate(c.date_control) },
    { id: 'checked', header: t('qc.checked'), numeric: true, accessor: checkedOf },
    { id: 'rebut', header: t('qc.scrap'), numeric: true, accessor: (c) => Number(c.quantite_rebut ?? 0) },
  ]
  const kpis: [string, string, string][] = stats ? [['total', t('qc.kpi.total'), String(stats.total_controles)], ['rate', t('qc.kpi.rate'), `${stats.taux_conformite} %`], ['open', t('qc.kpi.open'), String(stats.nc_ouvertes)], ['critical', t('qc.kpi.critical'), String(stats.nc_critiques)]] : []
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.quality')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('qc.new')}</button>} />
      {stats && <StatGrid>{kpis.map(([k, l, v]) => <Stat key={k} testId={`kpi-${k}`} label={l} value={v} tone={k === 'critical' ? 'danger' : k === 'open' ? 'warning' : undefined} />)}</StatGrid>}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="qualite" empty={{ text: t('empty.qualityChecks'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.qualityChecks')}</button> }} rows={data ?? []} columns={columns} getRowId={(c) => c.id} loading={isLoading} onRowClick={openRow} exportName="controles-qualite"
          facets={[{ id: 'statut', label: t('qc.filterStatus'), accessor: (c) => c.statut, format: (v) => t(`status.cq.${v}`, { defaultValue: String(v) }) }, { id: 'type', label: t('qc.filterType'), accessor: (c) => c.type_controle, format: (v) => t(`qc.type.${v}`, { defaultValue: String(v) }) }]} />
      )}
      <Drawer open={open} onOpenChange={setOpen} title={cur ? cur.cq_numero : t('qc.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
            <Field label={t('qc.of')} htmlFor="q-of">{cur ? <input id="q-of" readOnly value={cur.of_numero ?? ''} className={inputCls} /> : <SmartSelect id="q-of" options={ofOptions} value={f.of} clearable loading={ofsLoading} onChange={(v) => setF((s) => ({ ...s, of: v === null ? null : Number(v) }))} />}</Field>
            <Field label={t('qc.type')} htmlFor="q-type"><SmartSelect id="q-type" options={typeOptions} value={f.type} disabled={!!cur} onChange={(v) => setF((s) => ({ ...s, type: v === null ? 'FINAL' : String(v) }))} /></Field>
            <Field label={t('qc.inspector')} htmlFor="q-op">{cur ? <input id="q-op" readOnly value={[cur.operateur_prenom, cur.operateur_nom].filter(Boolean).join(' ')} className={inputCls} /> : <SmartSelect id="q-op" options={opOptions} value={f.op} clearable loading={opsLoading} onChange={(v) => setF((s) => ({ ...s, op: v === null ? null : Number(v) }))} />}</Field>
            <Field label={t('qc.date')} htmlFor="q-date"><DateInput id="q-date" value={f.date} disabled={!!cur} onChange={(e) => setF((s) => ({ ...s, date: e.target.value }))} className={inputCls} /></Field>
            <Field label={t('qc.checked')} htmlFor="q-checked"><input id="q-checked" inputMode="decimal" value={f.checked} onChange={(e) => setQty({ checked: e.target.value })} className={`${inputCls} num`} /></Field>
            <Field label={t('qc.good')} htmlFor="q-good"><input id="q-good" inputMode="decimal" value={f.good} onChange={(e) => setQty({ good: e.target.value })} className={`${inputCls} num`} /></Field>
            <Field label={t('qc.scrap')} htmlFor="q-scrap"><input id="q-scrap" inputMode="decimal" value={f.scrap} onChange={(e) => { setTouched((s) => ({ ...s, scrap: true })); setQty({ scrap: e.target.value }) }} className={`${inputCls} num`} /></Field>
            <Field label={t('qc.status')} htmlFor="q-statut"><SmartSelect id="q-statut" options={statusOptions} value={f.statut} onChange={(v) => { setTouched((s) => ({ ...s, statut: true })); setF((s) => ({ ...s, statut: v === null ? 'EN_ATTENTE' : String(v) })) }} /></Field>
            <Field label={t('qc.notes')} htmlFor="q-notes" className="sm:col-span-2"><textarea id="q-notes" rows={2} value={f.notes} onChange={(e) => setF((s) => ({ ...s, notes: e.target.value }))} className={inputCls} /></Field>
            {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            {cur && cur.statut === 'NON_CONFORME' && <Link to={`/production/non-conformities?cq=${cur.id}${cur.of_id ? `&of=${cur.of_id}` : ''}`} className="font-medium text-accent underline sm:col-span-2">{t('qc.declareNc')}</Link>}
          </form>
        )}
      </Drawer>
    </div>
  )
}
