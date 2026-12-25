import { PriceEdit } from '../../components/PriceEdit'
import { mayPrice } from '../../lib/priceRoles'
import { Flash } from '../../components/Flash'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FileText, Pencil, Trash2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { mayRead } from '../../lib/roles'
import { useT } from '../../i18n'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { StatusBadge } from '../../components/StatusBadge'
import { LineGrid } from '../../components/line-grid/LineGrid'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { ApiError, api, getSession, openDocument } from '../../lib/api'
import { reloadOnConflict, shownVersion } from '../../lib/version'
import { previewPdf } from '../../lib/pdfViewer'
import { money, fmtDate, businessTimeMs, fmtTime } from '../../lib/format'
import { useMateriaux } from '../../lib/queries'
import { NewArticleDialog } from '../../components/NewArticleDialog'
import { MaterialBadge } from './MaterialBadge'
import { useMaterials } from './materials'
import { isLate } from './ofRow'
import { DateInput } from '../../components/DateInput'
import { useConfirm } from '../../components/confirmContext'
import { OperatorPicker } from '../../components/OperatorPicker'

type Op = { id: number; ordre: number; operation_nom: string; statut: string; machine_id?: number | null; machine_nom?: string | null; operateurs_noms?: string; duree_reelle?: number | null; quantite_rebut?: number | string | null; debut?: string | null; fin?: string | null }

const pad = (n: number) => String(n).padStart(2, '0')
const hms = (secs: number) => `${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}:${pad(secs % 60)}`
const hm = (iso: string) => fmtTime(iso)
const elapsedSecs = (start: string | null | undefined, now: number) => { const t0 = businessTimeMs(start); return Number.isNaN(t0) ? 0 : Math.max(0, Math.floor((now - t0) / 1000)) }

/** Live counter of a running operation, refreshed every second. */
function Elapsed({ start, label }: { start: string; label: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(h) }, [])
  return <span role="timer" aria-label={label} className="font-mono font-semibold text-accent">{hms(elapsedSecs(start, now))}</span>
}
type BomLine = { id?: number; materiau_id: number; materiau_nom?: string; unite?: string; stock_actuel?: number; quantite_requise: number }
type OF = { id: number; numero: string; produit_id: number; produit_nom: string; produit_code?: string; quantite: number; priorite?: string; statut: string; client_nom?: string | null; commande_numero?: string | null; bl_id?: number | null; bl_numero?: string | null; date_echeance?: string | null; atelier?: string | null; chef_projet_nom?: string | null; notes?: string | null; sous_traitant?: string | null; sous_traitant_cout?: number; produit_prix_snapshot?: number; cout_matieres?: number; cout_main_oeuvre?: number; cout_sous_traitance?: number; cout_revient?: number; operations: Op[]; bom: BomLine[] }
type Doc = { id: number; filename: string; content_type: string; file_size: number; uploaded_by?: string | null; uploaded_at?: string; pour_atelier?: boolean }
type Short = { materiau: string; unite?: string; stock: number; requis: number; manque: number }
const card = 'rounded-xl border border-line bg-surface p-5'
const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent disabled:opacity-60'
const ALLOWED = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf', 'image/tiff']

/** Finds a key anywhere in a nested error body (the backend nests HTTPException details differently by layer). */
function findKey(body: unknown, key: string): unknown {
  if (!body || typeof body !== 'object') return undefined
  const o = body as Record<string, unknown>
  if (key in o) return o[key]
  for (const v of Object.values(o)) { const r = findKey(v, key); if (r !== undefined) return r }
  return undefined
}

export function OFDetailPage() {
  const { t, i18n } = useT()
  const { id } = useParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const { data: of, isLoading, error, refetch } = useQuery({ queryKey: ['of', id], queryFn: () => api<OF>(`/api/of/${id}`) })
  // Same writers as the server (routes/of/access.py OF_WRITE_ROLES): others only read the OF
  const canWrite = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER'].includes((getSession()?.role ?? '').toUpperCase())
  const refresh = () => { qc.invalidateQueries({ queryKey: ['of'] }); qc.invalidateQueries({ queryKey: ['materiaux'] }) }  // stock column follows OF stock moves
  const [err, setErr] = useState('')
  const materials = useMaterials()
  const [short, setShort] = useState<{ items: Short[]; das: number } | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [dup, setDup] = useState(false)
  const ask = useConfirm()
  const status = useMutation({ mutationFn: (statut: string) => api(`/api/of/${id}`, { method: 'PUT', body: { statut }, ifMatch: shownVersion(qc, ['of', id]) }), onSuccess: refresh, onError: reloadOnConflict(qc, ['of', id]) })
  const cancel = useMutation({ mutationFn: () => api(`/api/of/${id}/cancel`, { method: 'PUT', body: { reason: reason.trim() } }), onSuccess: refresh })

  async function move(statut: string, label: string) {
    // These steps move stock and cannot be stepped back: ask first.
    if (!(await ask({ title: label, message: t(`wo.ask.${statut}`, { numero: of?.numero ?? '' }), confirmLabel: label, tone: 'primary' }))) return
    setErr(''); setShort(null)
    try { await status.mutateAsync(statut) } catch (x) {
      const items = findKey((x as ApiError).body, 'shortfalls')
      if (x instanceof ApiError && x.status === 409 && Array.isArray(items)) {
        // The server approved the order despite the shortage and raised purchase requests: show what is missing.
        const das = findKey(x.body, 'das_crees')
        setShort({ items: items as Short[], das: Array.isArray(das) ? das.length : 0 }); refresh()
      } else setErr((x as Error).message)
    }
  }
  async function runCancel() {
    setErr('')
    if (!reason.trim()) return setErr(t('wo.cancelNeed'))
    try { await cancel.mutateAsync(); setCancelling(false); setReason('') } catch (x) { setErr((x as Error).message) }
  }
  if (error) return <QueryError error={error} onRetry={() => refetch()} />
  if (isLoading || !of) return <p className="text-muted">{t('common.loading')}</p>

  const open = of.statut === 'DRAFT' || of.statut === 'APPROVED' || of.statut === 'IN_PROGRESS'
  const editable = canWrite && (of.statut === 'DRAFT' || of.statut === 'APPROVED')
  const fmt = (v: number | null | undefined) => money(Number(v ?? 0), 'TND', i18n.language)
  const next: { to: string; label: string } | null = of.statut === 'DRAFT' ? { to: 'APPROVED', label: t('wo.act.approve') } : of.statut === 'APPROVED' ? { to: 'IN_PROGRESS', label: t('wo.act.start') } : of.statut === 'IN_PROGRESS' ? { to: 'COMPLETED', label: t('wo.act.complete') } : null
  const row = (k: string, v: React.ReactNode) => <div><dt className="text-sm text-muted">{k}</dt><dd className="font-medium">{v || '—'}</dd></div>
  return (
    <div className="space-y-6">
      <PageHeader back={{ to: '/production/work-orders', label: t('nav.i.workOrders') }} title={of.numero} subtitle={of.produit_nom}
        actions={<>
          <span className="self-center"><StatusBadge kind="of" value={of.statut} /></span>
          {next && canWrite && <button type="button" onClick={() => move(next.to, next.label)} disabled={status.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{next.label}</button>}
          {of.statut === 'IN_PROGRESS' && canWrite && <Link to={`/production/quality?of=${of.id}&qty=${of.quantite}`} className={btn}>{t('wo.act.qc')}</Link>}
          {editable && <button type="button" onClick={() => nav(`/production/work-orders/${of.id}/edit`)} className={btn}>{t('wo.act.edit')}</button>}
          {canWrite && <button type="button" onClick={() => setDup(true)} className={btn}>{t('wo.act.duplicate')}</button>}
          {of.statut === 'COMPLETED' && <button type="button" onClick={() => previewPdf(`/api/of/${of.id}/fiche`, { title: `${t('wo.act.pdf')} ${of.numero ?? ''}` }).catch((x) => setErr((x as Error).message))} className={`${btn} inline-flex items-center gap-2`}><FileText size={16} aria-hidden />{t('wo.act.pdf')}</button>}
          <button type="button" onClick={() => nav(`/production/non-conformities?of=${of.id}`)} className={btn}>{t('wo.act.reportNc')}</button>
          {open && canWrite && <button type="button" onClick={() => { setCancelling(true); setErr('') }} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('wo.act.cancel')}</button>}
        </>} />
      {short && (
        <div role="alert" className="rounded-xl border border-warning bg-warning-bg p-4 text-warning">
          <p className="font-semibold">{t('wo.shortTitle')}</p>
          <p className="mb-2">{t('wo.shortBody', { n: short.das })}</p>
          <table className="stack-phone w-full text-fg"><thead><tr className="text-start text-sm"><th className="font-medium">{t('wo.shortMaterial')}</th><th className="text-end font-medium">{t('wo.shortStock')}</th><th className="text-end font-medium">{t('wo.shortNeeded')}</th><th className="text-end font-medium">{t('wo.shortMissing')}</th></tr></thead>
            <tbody>{short.items.map((s, i) => <tr key={i} className="border-t border-line"><td>{s.materiau}</td><td className="num text-end">{s.stock} {s.unite}</td><td className="num text-end">{s.requis}</td><td className="num text-end font-semibold">{s.manque}</td></tr>)}</tbody></table>
        </div>
      )}
      {err && !short && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
      {cancelling && (
        <section className={`${card} space-y-3`}>
          <Field label={t('wo.cancelReason')} htmlFor="wo-reason"><input id="wo-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
          <button type="button" onClick={runCancel} disabled={cancel.isPending} className="rounded-md bg-danger px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('wo.cancelConfirm')}</button>
        </section>
      )}
      <section className={card}>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {row(t('wo.product'), of.produit_nom)}{row(t('wo.qty'), of.quantite)}{row(t('wo.client'), of.client_nom)}{row(t('wo.order'), of.commande_numero)}{row(t('wo.bl'), of.bl_id ? <Link to={`/sales/delivery/${of.bl_id}`} className="text-accent hover:underline">{of.bl_numero}</Link> : null)}
          {row(t('wo.priority'), <StatusBadge kind="priorite" value={of.priorite} />)}
          {row(t('wo.due'), <span className={isLate(of) ? 'text-danger' : ''}>{fmtDate(of.date_echeance)}{isLate(of) ? ` — ${t('wo.late')}` : ''}</span>)}
          {materials.has(of.id) && row(t('wo.mat.header'), <MaterialBadge m={materials.get(of.id)} detail />)}
          {row(t('wo.workshop'), of.atelier)}{row(t('wo.manager'), of.chef_projet_nom)}
          {of.sous_traitant ? row(t('wo.subcontractor'), of.sous_traitant) : null}
        </dl>
        {of.notes && <p className="mt-4 text-muted">{of.notes}</p>}
      </section>
      <Operations of={of} editable={open && canWrite} onChanged={refresh} />
      <Materials of={of} editable={editable || (canWrite && of.statut === 'IN_PROGRESS')} onChanged={refresh} />
      <section aria-label={t('wo.costs')} className={card}>
        <h2 className="mb-3 text-base font-semibold">{t('wo.costs')}</h2>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {row(t('wo.cost.materials'), fmt(of.cout_matieres))}{row(t('wo.cost.labour'), fmt(of.cout_main_oeuvre))}{row(t('wo.cost.subcontract'), fmt(of.cout_sous_traitance))}
          <div><dt className="text-sm text-muted">{t('wo.cost.total')}</dt><dd data-testid="cost-total" className="num font-semibold">{fmt(of.cout_revient)}</dd></div>
          <div><dt className="text-sm text-muted">{t('wo.cost.price')}</dt><dd data-testid="cost-price" className="num font-semibold">{fmt(of.produit_prix_snapshot)}{mayPrice() && of.statut !== 'CANCELLED' && (of.statut !== 'COMPLETED' || Number(of.produit_prix_snapshot) > 0)
            && <PriceEdit url={`/api/of/${of.id}/prix`} price={of.produit_prix_snapshot} label={`${of.numero} · ${of.produit_nom}`} catalogue />}</dd></div>
        </dl>
        {of.statut !== 'CANCELLED' && Number(of.produit_prix_snapshot ?? 0) <= 0 && <PriceFix of={of} onChanged={refresh} />}
      </section>
      <Documents id={of.id} />
      <Drawer open={dup} onOpenChange={setDup} title={t('wo.dupTitle')}>
        {dup && <Duplicate of={of} onDone={(newId) => { setDup(false); refresh(); nav(`/production/work-orders/${newId}`) }} />}
      </Drawer>
    </div>
  )
}

function Duplicate({ of, onDone }: { of: OF; onDone: (id: number) => void }) {
  const { t } = useT()
  const [qty, setQty] = useState(String(of.quantite))
  const [due, setDue] = useState((of.date_echeance ?? '').slice(0, 10))
  const [err, setErr] = useState('')
  const dup = useMutation({ mutationFn: () => api<{ id: number }>(`/api/of/${of.id}/duplicate`, { method: 'POST', body: { quantite: Math.round(parseNumber(qty) ?? of.quantite), ...(due ? { date_echeance: due } : {}) } }) })
  async function run() { setErr(''); try { const r = await dup.mutateAsync(); onDone(r.id) } catch (x) { setErr((x as Error).message) } }
  return (
    <div className="space-y-4">
      <Field label={t('wo.dupQty')} htmlFor="dp-qty"><input id="dp-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className={`${inputCls} num`} /></Field>
      <Field label={t('wo.dupDue')} htmlFor="dp-due"><DateInput id="dp-due" value={due} onChange={(e) => setDue(e.target.value)} className={inputCls} /></Field>
      {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      <button type="button" onClick={run} disabled={dup.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('wo.dupConfirm')}</button>
    </div>
  )
}

function PriceFix({ of, onChanged }: { of: OF; onChanged: () => void }) {
  const { t } = useT()
  const [price, setPrice] = useState('')
  const [err, setErr] = useState('')
  const set = useMutation({ mutationFn: (p: number) => api(`/api/of/${of.id}/prix-snapshot?prix=${p}`, { method: 'PUT' }), onSuccess: onChanged })
  async function run() {
    setErr('')
    const p = parseNumber(price)
    if (p === undefined || p <= 0) return setErr(t('wo.cost.priceInvalid'))
    try { await set.mutateAsync(p) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <div className="mt-4 space-y-3 rounded-md bg-warning-bg p-4">
      <p className="font-medium text-warning">{t('wo.cost.noPrice')}</p>
      {of.statut === 'COMPLETED' && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('wo.cost.setPrice')} htmlFor="wo-price"><input id="wo-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className={`${inputCls} num`} /></Field>
          <button type="button" onClick={run} disabled={set.isPending} className={btn}>{t('wo.cost.setPriceSave')}</button>
        </div>
      )}
      {err && <p role="alert" className="text-danger">{err}</p>}
    </div>
  )
}

function Operations({ of, editable, onChanged }: { of: OF; editable: boolean; onChanged: () => void }) {
  const { t } = useT()
  const ask = useConfirm()
  const { data: machines = [], isLoading: machinesLoading } = useQuery({ queryKey: ['machines'], queryFn: () => api<{ id: number; code: string; nom: string }[]>('/api/machines'), enabled: mayRead(['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER', 'WAREHOUSE_MANAGER', 'FINANCE']) })
  const { data: ops = [] } = useQuery({ queryKey: ['operateurs'], queryFn: () => api<{ id: number; nom: string; prenom: string; specialite?: string | null }[]>('/api/operateurs') })
  const { data: types = [], isLoading: typesLoading } = useQuery({ queryKey: ['operation-types'], queryFn: () => api<{ id: number; nom: string }[]>('/api/operation-types'), enabled: mayRead(['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER']) })
  // Who is on a running operation of another order (whoever leads it), so that one person is not given two jobs at once.
  const running = useQuery({ queryKey: ['of', 'busy', of.id], queryFn: () => api<{ operateur_id: number; ofs: string[] }[]>('/api/of/operateurs-occupes', { params: { hors_of: of.id } }), enabled: editable, refetchInterval: 30_000, retry: false })
  const busy = new Map((Array.isArray(running.data) ? running.data : []).map((x) => [x.operateur_id, x.ofs.join(', ')]))
  const [err, setErr] = useState('')
  const [assign, setAssign] = useState<{ op: Op; ids: number[] } | null>(null)
  const [nf, setNf] = useState<{ name: string; machine: number | null; ids: number[] }>({ name: '', machine: null, ids: [] })
  const [nfErr, setNfErr] = useState('')
  const typeOptions = useMemo(() => types.map((x) => ({ value: x.nom, label: x.nom })), [types])
  const machineOptions = useMemo(() => machines.map((m) => ({ value: m.id, label: m.nom, hint: m.code, keywords: [m.code] })), [machines])
  const put = useMutation({ mutationFn: ({ op, body }: { op: number; body: unknown }) => api(`/api/of/${of.id}/operations/${op}`, { method: 'PUT', body }), onSuccess: onChanged })
  const del = useMutation({ mutationFn: (op: number) => api(`/api/of/${of.id}/operations/${op}`, { method: 'DELETE' }), onSuccess: onChanged })
  const add = useMutation({ mutationFn: () => api(`/api/of/${of.id}/operations`, { method: 'POST', body: { operation_nom: nf.name, ...(nf.machine !== null ? { machine_id: nf.machine } : {}), operateur_ids: nf.ids } }), onSuccess: onChanged })
  const assignMut = useMutation({ mutationFn: ({ op, ids }: { op: number; ids: number[] }) => api(`/api/of/${of.id}/operations/${op}/operateurs`, { method: 'PUT', body: ids }), onSuccess: onChanged })
  const run = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn() } catch (x) { setErr((x as Error).message) } }
  const opName = (o: { nom: string; prenom: string }) => `${o.prenom} ${o.nom}`
  const startAssign = (op: Op) => { const names = (op.operateurs_noms ?? '').split(', ').filter(Boolean); setAssign({ op, ids: ops.filter((o) => names.includes(opName(o))).map((o) => o.id) }) }
  async function submitAdd() {
    setNfErr('')
    if (!nf.name) return setNfErr(t('wo.op.needName'))
    try { await add.mutateAsync(); setNf({ name: '', machine: null, ids: [] }) } catch (x) { setNfErr((x as Error).message) }
  }
  // Operations are started from here once the OF is approved: the first one puts the OF in production
  const canRun = editable && (of.statut === 'APPROVED' || of.statut === 'IN_PROGRESS')
  // The actual time of an operation stays correctable in every status (costs follow)
  const [time, setTime] = useState<{ id: number; val: string } | null>(null)
  // Finishing: the measured minutes are proposed and can be corrected before confirming
  const [finish, setFinish] = useState<{ id: number; val: string } | null>(null)
  async function confirmFinish() {
    if (!finish) return
    const v = finish.val.trim() === '' ? NaN : Number(finish.val.replace(',', '.'))
    if (!Number.isInteger(v) || v < 0) return setErr(t('wo.op.timeInvalid'))
    await run(async () => { await put.mutateAsync({ op: finish.id, body: { statut: 'COMPLETED', duree_reelle: v } }); setFinish(null) })
  }
  async function saveTime() {
    if (!time) return
    const v = time.val.trim() === '' ? NaN : Number(time.val.replace(',', '.'))
    if (!Number.isInteger(v) || v < 0) return setErr(t('wo.op.timeInvalid'))
    await run(async () => { await put.mutateAsync({ op: time.id, body: { duree_reelle: v } }); setTime(null) })
  }
  return (
    <section aria-label={t('wo.ops')} className={card}>
      <h2 className="mb-3 text-base font-semibold">{t('wo.ops')}</h2>
      {err && <p role="alert" className="mb-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      {of.statut === 'APPROVED' && of.operations.some((o) => o.statut === 'PENDING') && <p role="note" className="mb-3 text-sm text-muted">{t('wo.op.startHint')}</p>}
      {of.operations.length === 0 ? <p className="text-muted">{t('wo.op.none')}</p> : (
        <div className="overflow-x-auto"><table className="stack-phone w-full">
          <thead><tr className="text-start text-sm text-muted"><th className="py-1 font-medium">{t('wo.op.order')}</th><th className="py-1 font-medium">{t('wo.op.name')}</th><th className="py-1 font-medium">{t('wo.op.machine')}</th><th className="py-1 font-medium">{t('wo.op.operators')}</th><th className="py-1 font-medium">{t('wo.op.status')}</th><th className="py-1 text-end font-medium">{t('wo.op.duration')}</th><th /></tr></thead>
          <tbody>{of.operations.map((o) => (
            <Fragment key={o.id}>
            <tr className="border-t border-line">
              <td className="num py-2">{o.ordre}</td><td className="py-2"><span className="font-medium">{o.operation_nom}</span>
                {(o.debut || o.fin) && <span className="block text-xs text-muted">{o.debut ? t('wo.op.startedAt', { time: hm(o.debut) }) : ''}{o.debut && o.fin ? ' · ' : ''}{o.fin ? t('wo.op.endedAt', { time: hm(o.fin) }) : ''}</span>}</td><td className="py-2">{o.machine_nom}</td><td className="py-2">{o.operateurs_noms}</td>
              <td className="py-2"><StatusBadge kind="ofop" value={o.statut} />{Number(o.quantite_rebut) > 0 && <span className="block text-xs text-danger">{t('wo.op.rejected', { n: Number(o.quantite_rebut) })}</span>}</td><td className="num py-2 text-end whitespace-nowrap">
                {canRun && o.statut === 'IN_PROGRESS' && o.debut ? <Elapsed start={o.debut} label={t('wo.op.timerNamed', { name: o.operation_nom })} /> : (o.duree_reelle ?? '')}
                    {!(canRun && o.statut === 'IN_PROGRESS') && time?.id !== o.id && <button type="button" aria-label={t('wo.op.editTimeNamed', { name: o.operation_nom })} title={t('wo.op.editTime')}
                      onClick={() => { setErr(''); setTime({ id: o.id, val: o.duree_reelle == null ? '' : String(o.duree_reelle) }) }}
                      className="ms-2 rounded-md p-1 align-middle text-muted hover:bg-surface-3 hover:text-fg max-lg:p-3"><Pencil size={13} /></button>}
              </td>
              <td className="py-2 text-end whitespace-nowrap">
                {canRun && o.statut === 'PENDING' && <button type="button" aria-label={t('wo.op.startNamed', { name: o.operation_nom })} onClick={() => run(() => put.mutateAsync({ op: o.id, body: { statut: 'IN_PROGRESS' } }))} className="me-2 rounded-md border border-line px-3 py-1 text-sm hover:border-accent">{t('wo.op.start')}</button>}
                {canRun && o.statut === 'IN_PROGRESS' && finish?.id !== o.id && <button type="button" aria-label={t('wo.op.finishNamed', { name: o.operation_nom })} onClick={() => { setErr(''); setTime(null); setFinish({ id: o.id, val: String(Math.max(1, Math.round(elapsedSecs(o.debut, Date.now()) / 60))) }) }} className="me-2 rounded-md border border-line px-3 py-1 text-sm hover:border-accent">{t('wo.op.finish')}</button>}
                {editable && <button type="button" aria-label={`${t('wo.op.assign')} ${o.operation_nom}`} onClick={() => startAssign(o)} className="me-2 rounded-md border border-line px-3 py-1 text-sm hover:border-accent">{t('wo.op.operators')}</button>}
                {editable && <button type="button" aria-label={`${t('wo.op.delete')} ${o.operation_nom}`} title={t('wo.op.delete')} onClick={async () => { if (await ask({ message: t('wo.op.deleteConfirm', { nom: o.operation_nom }), confirmLabel: t('wo.op.delete') })) run(() => del.mutateAsync(o.id)) }} className="rounded-md p-1.5 text-muted hover:bg-surface-3 hover:text-danger max-lg:p-3"><Trash2 size={14} /></button>}
              </td>
            </tr>
            {(finish?.id === o.id || time?.id === o.id) && (
              <tr className="border-t-0">
                <td colSpan={7} className="pb-3">
                  {finish?.id === o.id ? (
                    <div className="sticky start-0 flex w-fit max-w-[calc(100vw-5rem)] flex-wrap items-center gap-2 sm:ms-auto">
                    <input aria-label={t('wo.op.finishTimeNamed', { name: o.operation_nom })} inputMode="numeric" autoFocus value={finish.val}
                      onChange={(e) => setFinish({ id: o.id, val: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirmFinish() } else if (e.key === 'Escape') setFinish(null) }}
                      className={`${inputCls} num w-28 py-1 text-end`} />
                    <button type="button" onClick={confirmFinish} disabled={put.isPending} className="rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent hover:bg-accent-hover">{t('wo.op.finishConfirm')}</button>
                    <button type="button" onClick={() => setFinish(null)} className="rounded-md px-3 py-1.5 text-sm text-muted hover:text-fg">{t('common.cancel')}</button>
                  </div>
                  ) : time && (
                    <div className="sticky start-0 flex w-fit max-w-[calc(100vw-5rem)] flex-wrap items-center gap-2 sm:ms-auto">
                    <input aria-label={t('wo.op.timeNamed', { name: o.operation_nom })} inputMode="numeric" autoFocus value={time.val}
                      onChange={(e) => setTime({ id: o.id, val: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveTime() } else if (e.key === 'Escape') setTime(null) }}
                      className={`${inputCls} num w-28 py-1 text-end`} />
                    <button type="button" onClick={saveTime} disabled={put.isPending} className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent">{t('common.save')}</button>
                    <button type="button" onClick={() => setTime(null)} className="rounded-md px-3 py-1.5 text-sm text-muted hover:text-fg">{t('common.cancel')}</button>
                  </div>
                  )}
                </td>
              </tr>
            )}
            </Fragment>))}
          </tbody></table></div>
      )}
      {assign && (
        <div role="group" aria-label={`${t('wo.op.assign')} ${assign.op.operation_nom}`} className="mt-4 space-y-2 rounded-md border border-line p-3">
          <p className="font-medium">{assign.op.operation_nom}</p>
          <OperatorPicker key={assign.op.id} busy={busy} task={assign.op.operation_nom} people={ops} value={assign.ids} onChange={(ids) => setAssign({ ...assign, ids })} />
          <div className="flex gap-2">
            <button type="button" onClick={() => run(async () => { await assignMut.mutateAsync({ op: assign.op.id, ids: assign.ids }); setAssign(null) })} className={btn}>{t('wo.op.assignSave')}</button>
            <button type="button" onClick={() => setAssign(null)} className={btn}>{t('common.cancel')}</button>
          </div>
        </div>
      )}
      {editable && (
        <section aria-label={t('wo.op.add')} className="mt-5 border-t border-line pt-4">
          <h3 className="mb-3 font-semibold">{t('wo.op.add')}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('wo.op.name')} htmlFor="no-name"><SmartSelect id="no-name" options={typeOptions} value={nf.name || null} loading={typesLoading} onChange={(v) => setNf((s) => ({ ...s, name: v === null ? '' : String(v) }))} onCreate={(x) => setNf((s) => ({ ...s, name: x }))} /></Field>
            <Field label={t('wo.op.machine')} htmlFor="no-machine"><SmartSelect id="no-machine" options={machineOptions} value={nf.machine} clearable loading={machinesLoading} onChange={(v) => setNf((s) => ({ ...s, machine: v === null ? null : Number(v) }))} /></Field>
          </div>
          <div className="mt-3"><OperatorPicker busy={busy} task={nf.name} people={ops} value={nf.ids} onChange={(ids) => setNf((s) => ({ ...s, ids }))} /></div>
          {nfErr && <p role="alert" className="mt-3 text-danger">{nfErr}</p>}
          <button type="button" onClick={submitAdd} disabled={add.isPending} className={`${btn} mt-3`}>{t('wo.op.addSave')}</button>
        </section>
      )}
    </section>
  )
}

function Materials({ of, editable, onChanged }: { of: OF; editable: boolean; onChanged: () => void }) {
  const { t } = useT()
  const { data: mats = [], isLoading } = useMateriaux()
  type R = { materiau_id: number | null; qty: string }
  const [rows, setRows] = useState<R[]>(of.bom.map((b) => ({ materiau_id: b.materiau_id, qty: String(b.quantite_requise) })))
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const options = useMemo(() => mats.map((m) => ({ value: m.id, label: m.code ? `${m.code} · ${m.nom}` : m.nom })), [mats])
  // Once production has started the materials are already out of stock: no shortage to flag
  const started = of.statut === 'IN_PROGRESS' || of.statut === 'COMPLETED' || of.statut === 'CANCELLED'
  const stockOf = (id: number | null) => Number(mats.find((m) => m.id === id)?.stock_actuel ?? of.bom.find((b) => b.materiau_id === id)?.stock_actuel ?? 0)
  const save = useMutation({ mutationFn: (body: unknown) => api(`/api/of/${of.id}/bom`, { method: 'PUT', body }), onSuccess: onChanged })
  // "Create «…»" opens the article popup; the row gets the article once it is created
  const [ask, setAsk] = useState<{ row: number; nom: string } | null>(null)
  const createArticle = (row: number, nom: string) => { setMsg(''); setErr(''); setAsk({ row, nom }) }
  function created(id: number, nom: string, da?: { numero?: string; error?: string }) {
    const row = ask?.row
    setAsk(null)
    setRows((s) => s.map((r, j) => (j === row ? { ...r, materiau_id: id } : r)))
    if (da?.error) setErr(t('mat.createdDaFailed', { nom, error: da.error }))
    else setMsg(da?.numero ? t('mat.createdWithDa', { nom, numero: da.numero }) : t('mat.createdInline', { nom }))
  }
  async function submit() {
    setMsg(''); setErr('')
    const body = rows.flatMap((r) => { const q = parseNumber(r.qty); return r.materiau_id !== null && q !== undefined && q > 0 ? [{ materiau_id: r.materiau_id, quantite_requise: q }] : [] })
    try { await save.mutateAsync(body); setMsg(t('wo.bom.saved')) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <section aria-label={t('wo.bom')} className={card}>
      <h2 className="mb-3 text-base font-semibold">{t('wo.bom')}</h2>
      {editable && of.statut === 'IN_PROGRESS' && <p role="note" className="mb-3 text-sm text-muted">{t('wo.bom.startedNote')}</p>}
      <LineGrid<R> rows={rows} minWidth="min-w-[520px]" fixedRows={!editable} addLabel={t('wo.bom.add')} removeLabel={t('wo.bom.remove')}
        columns={[
          { id: 'materiau_id', header: t('wo.bom.material'), kind: editable ? 'select' : 'readonly', options, loading: isLoading, ariaLabel: t('wo.bom.material'), onCreate: editable ? createArticle : undefined, value: (r) => r.materiau_id, render: (r) => mats.find((m) => m.id === r.materiau_id)?.nom ?? of.bom.find((b) => b.materiau_id === r.materiau_id)?.materiau_nom ?? '' },
          { id: 'qty', header: t('wo.bom.qty'), kind: editable ? 'number' : 'readonly', width: 'w-36', align: 'right', ariaLabel: t('wo.bom.qty'), value: (r) => r.qty },
          { id: 'stock', header: t('wo.bom.stock'), kind: 'readonly', width: 'w-48', align: 'right', value: (r) => stockOf(r.materiau_id), render: (r) => { const need = parseNumber(r.qty) ?? 0; const st = stockOf(r.materiau_id); const short = !started && st < need; return <span className={short ? 'font-semibold text-danger' : 'text-muted'}>{st}{short ? ` · ${t('wo.bom.short')}` : ''}</span> } },
        ]}
        onAdd={() => setRows((s) => [...s, { materiau_id: null, qty: '' }])} onRemove={(i) => setRows((s) => s.filter((_, j) => j !== i))}
        onCell={(i, c, v) => setRows((s) => s.map((r, j) => (j !== i ? r : c === 'materiau_id' ? { ...r, materiau_id: v == null || v === '' ? null : Number(v) } : { ...r, qty: String(v ?? '') })))} />
      <Flash text={msg} className="mt-3" />
      {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      {ask && <NewArticleDialog key={`${ask.row}:${ask.nom}`} nom={ask.nom} ofId={of.id} onClose={() => setAsk(null)} onCreated={created} />}
      {editable && <button type="button" onClick={submit} disabled={save.isPending} className={`${btn} mt-4`}>{t('wo.bom.save')}</button>}
    </section>
  )
}

function Documents({ id }: { id: number }) {
  const { t } = useT()
  const ask = useConfirm()
  const qc = useQueryClient()
  const { data: docs = [] } = useQuery({ queryKey: ['of', id, 'docs'], queryFn: () => api<Doc[]>(`/api/of/${id}/documents`), retry: false, enabled: mayRead(['ADMIN', 'MANAGER', 'FINANCE', 'CHEF_ATELIER', 'QUALITY_MANAGER']) })
  const [err, setErr] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['of', id, 'docs'] })
  const upload = useMutation({ mutationFn: (body: unknown) => api(`/api/of/${id}/documents`, { method: 'POST', body }), onSuccess: refresh })
  const show = useMutation({ mutationFn: (d: Doc) => api(`/api/of/${id}/documents/${d.id}`, { method: 'PUT', body: { pour_atelier: !d.pour_atelier } }), onSuccess: refresh, onError: (x) => setErr((x as Error).message) })
  const canShow = ['ADMIN', 'MANAGER', 'CHEF_ATELIER'].includes((getSession()?.role ?? '').toUpperCase())
  const del = useMutation({ mutationFn: (d: number) => api(`/api/of/${id}/documents/${d}`, { method: 'DELETE' }), onSuccess: refresh })
  // the server lets only an administrator or a manager delete a document
  const canDelete = ['ADMIN', 'MANAGER'].includes((getSession()?.role ?? '').toUpperCase())
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    setErr('')
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    if (!ALLOWED.includes(file.type)) return setErr(t('wo.docs.badType'))
    if (file.size > 5 * 1024 * 1024) return setErr(t('wo.docs.tooBig'))
    const data = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(r.error); r.readAsDataURL(file) })
    try { await upload.mutateAsync({ filename: file.name, content_type: file.type, file_data: data }) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <section aria-label={t('wo.docs')} className={card}>
      <h2 className="mb-3 text-base font-semibold">{t('wo.docs')}</h2>
      {docs.length === 0 ? <p className="text-muted">{t('wo.docs.none')}</p> : (
        <ul>{docs.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-2">
            <span className="font-medium">{d.filename}</span><span className="num text-sm text-muted">{Math.round(d.file_size / 1024)} Ko{d.uploaded_by ? ` · ${d.uploaded_by}` : ''}</span>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!d.pour_atelier} disabled={!canShow || show.isPending} aria-label={t('wo.docs.workshopOf', { nom: d.filename })} onChange={() => show.mutate(d)} />{t('wo.docs.workshop')}</label>
            <span className="whitespace-nowrap">
              <button type="button" aria-label={`${t('wo.docs.open')} ${d.filename}`} onClick={() => openDocument(`/api/of/${id}/documents/${d.id}/download`).catch((x) => setErr((x as Error).message))} className="me-2 rounded-md border border-line px-3 py-1 text-sm hover:border-accent">{t('wo.docs.open')}</button>
              {canDelete && <button type="button" aria-label={`${t('wo.docs.delete')} ${d.filename}`} title={t('wo.docs.delete')} onClick={async () => { if (await ask({ message: t('wo.docs.deleteConfirm', { nom: d.filename }), confirmLabel: t('wo.docs.delete') })) del.mutate(d.id, { onError: (x) => setErr((x as Error).message) }) }} className="rounded-md p-1.5 text-muted hover:bg-surface-3 hover:text-danger max-lg:p-3"><Trash2 size={14} /></button>}
            </span>
          </li>))}
        </ul>
      )}
      {docs.length > 0 && <p className="mt-2 text-sm text-muted">{t('wo.docs.workshopHint')}</p>}
      <label className="mt-4 block"><span className="mb-1 block text-sm font-medium">{t('wo.docs.add')}</span><input type="file" accept="application/pdf,image/*" onChange={pick} aria-label={t('wo.docs.add')} /></label>
      {err && <p role="alert" className="mt-3 text-danger">{err}</p>}
    </section>
  )
}
