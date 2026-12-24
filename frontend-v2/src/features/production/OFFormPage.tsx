import { Flash } from '../../components/Flash'
import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { X } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { LineGrid } from '../../components/line-grid/LineGrid'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { api } from '../../lib/api'
import { addDays, isoToday } from '../../lib/dates'
import { optionsFrom } from '../../lib/options'
import { useClientChoices, useMateriaux } from '../../lib/queries'
import { DateInput } from '../../components/DateInput'
import { NewProductDialog } from '../../components/NewProductDialog'
import { NewArticleDialog } from '../../components/NewArticleDialog'
import { DraftBanner } from '../../components/DraftBanner'
import { useDraft } from '../../lib/useDraft'
import { useConfirm } from '../../components/confirmContext'

type ProdBom = { materiau_id: number; quantite_par_unite: number }
type Prod = { id: number; code?: string; nom: string; unite?: string | null; famille?: string | null; is_configurable?: boolean; bom?: ProdBom[] }
type Char = { id: number; code: string; label: string; required: boolean; values: { id: number; value: string; label: string }[] }
type OpRow = { name: string; machine: number | null; opIds: number[]; names?: Record<number, string>; ordre?: number }
type BomRow = { materiau_id: number | null; qty: string; per: number | null; manual: boolean }
type Initial = { produit: number | null; qty: string; prio: string; client: number | null; chef: number | null; plan: string; atelier: string; due: string; notes: string; subName: string; subOp: string; subCost: string; ops: OpRow[]; bom: BomRow[] }
type OFFull = { id: number; numero?: string; version?: number; statut: string; produit_id: number; quantite: number; priorite?: string; client_id?: number | null; chef_projet_id?: number | null; plan_numero?: string | null; atelier?: string | null; date_echeance?: string | null; notes?: string | null; sous_traitant?: string | null; sous_traitant_op?: string | null; sous_traitant_cout?: number; bom: { materiau_id: number; quantite_requise: number }[] }
const PRIORITIES = ['BASSE', 'NORMAL', 'HAUTE', 'URGENT']
const card = 'rounded-xl border border-line bg-surface p-5'
const round = (n: number) => String(Math.round(n * 1e6) / 1e6)

export function OFFormPage() {
  const { t } = useT()
  const { id } = useParams()
  const nav = useNavigate()
  const edit = !!id
  const of = useQuery({ queryKey: ['of', id], queryFn: () => api<OFFull>(`/api/of/${id}`), enabled: edit })
  const ops = useQuery({ queryKey: ['of', id, 'operations'], queryFn: () => api<{ operation_nom?: string; nom?: string; machine_id?: number | null; ordre?: number; operateurs?: { id: number; nom?: string; prenom?: string }[] }[]>(`/api/of/${id}/operations`), enabled: edit, retry: false })
  const prods = useQuery({ queryKey: ['produits', 'full'], queryFn: () => api<Prod[]>('/api/produits') })
  if (prods.error) return <QueryError error={prods.error} onRetry={() => prods.refetch()} />
  if (of.error) return <QueryError error={of.error} onRetry={() => of.refetch()} />
  if (prods.isLoading || (edit && (of.isLoading || ops.isLoading))) return <p className="text-muted">{t('common.loading')}</p>
  if (edit && of.data && (of.data.statut === 'COMPLETED' || of.data.statut === 'CANCELLED')) return <p role="alert" className="rounded-md bg-warning-bg px-4 py-3 text-warning">{t('wf.locked')}</p>
  const o = of.data
  const initial: Initial = o ? {
    produit: o.produit_id, qty: String(o.quantite), prio: o.priorite ?? 'NORMAL', client: o.client_id ?? null, chef: o.chef_projet_id ?? null, plan: o.plan_numero ?? '', atelier: o.atelier ?? '', due: (o.date_echeance ?? '').slice(0, 10), notes: o.notes ?? '',
    subName: o.sous_traitant ?? '', subOp: o.sous_traitant_op ?? '', subCost: o.sous_traitant_cout ? String(o.sous_traitant_cout) : '',
    ops: (ops.data ?? []).map((x) => ({ name: x.operation_nom ?? x.nom ?? '', machine: x.machine_id ?? null, opIds: (x.operateurs ?? []).map((w) => w.id), names: Object.fromEntries((x.operateurs ?? []).map((w) => [w.id, `${w.prenom ?? ''} ${w.nom ?? ''}`.trim()])), ordre: x.ordre })),
    bom: o.bom.map((b) => ({ materiau_id: b.materiau_id, qty: String(b.quantite_requise), per: o.quantite > 0 ? Number(b.quantite_requise) / o.quantite : null, manual: false })),
  } : { produit: null, qty: '1', prio: 'NORMAL', client: null, chef: null, plan: '', atelier: '', due: addDays(isoToday(), 14), notes: '', subName: '', subOp: '', subCost: '', ops: [{ name: '', machine: null, opIds: [] }], bom: [] }
  return <Form key={id ?? 'new'} id={id ? Number(id) : null} version={o?.version} numero={o?.numero} initial={initial} prods={prods.data ?? []} onDone={(newId) => nav(`/production/work-orders/${newId}`)} />
}

function Form({ id, numero, version: loadedVersion, initial, prods, onDone }: { id: number | null; numero?: string; version?: number; initial: Initial; prods: Prod[]; onDone: (id: number) => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const ask = useConfirm()
  const edit = id !== null
  const [version] = useState(loadedVersion)   // pinned when the form opens: a refresh must not hide a concurrent save
  const [f, setF] = useState(initial)
  const [dueTouched] = useState(true)
  void dueTouched
  const [sel, setSel] = useState<Record<string, string>>({})
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  // Leaving with changes asks first. New work orders are also autosaved locally (header, operations, materials, options).
  const draft = useDraft({ f, sel }, { key: 'work-order:new', store: !edit, message: t('draft.leaveAsk') })
  const [askProd, setAskProd] = useState<string | null>(null)
  // "Create «…»" in a material cell opens the article popup; the row gets the article once created
  const [askMat, setAskMat] = useState<{ row: number; nom: string } | null>(null)
  const [matMsg, setMatMsg] = useState('')
  function matCreated(mid: number, nom: string, da?: { numero?: string; error?: string }) {
    const row = askMat?.row
    setAskMat(null)
    setF((s) => ({ ...s, bom: s.bom.map((r, j) => (j === row ? { ...r, materiau_id: mid, manual: true } : r)) }))
    if (da?.error) { setMatMsg(''); setErr(t('mat.createdDaFailed', { nom, error: da.error })) }
    else setMatMsg(da?.numero ? t('mat.createdWithDa', { nom, numero: da.numero }) : t('mat.createdInline', { nom }))
  }
  const set = <K extends keyof Initial>(k: K, v: Initial[K]) => setF((s) => ({ ...s, [k]: v }))
  const { data: clients = [], isLoading: clientsLoading } = useClientChoices()
  const { data: mats = [], isLoading: matsLoading } = useMateriaux()
  const { data: machines = [], isLoading: machinesLoading } = useQuery({ queryKey: ['machines'], queryFn: () => api<{ id: number; code: string; nom: string; atelier?: string | null }[]>('/api/machines') })
  const { data: operators = [], isLoading: opsLoading } = useQuery({ queryKey: ['operateurs'], queryFn: () => api<{ id: number; nom: string; prenom: string }[]>('/api/operateurs') })
  const { data: types = [], isLoading: typesLoading } = useQuery({ queryKey: ['operation-types'], queryFn: () => api<{ id: number; nom: string }[]>('/api/operation-types') })
  const users = useQuery({ queryKey: ['of-chefs'], queryFn: () => api<{ id: number; nom: string; prenom: string }[]>('/api/of/chefs'), retry: false })
  const prod = prods.find((p) => p.id === f.produit)
  const config = useQuery({ queryKey: ['variants', 'config', f.produit], queryFn: () => api<{ characteristics: Char[] }>(`/api/variants/product/${f.produit}/config`), enabled: !edit && !!prod?.is_configurable, retry: false })
  const chars = !edit && prod?.is_configurable ? (config.data?.characteristics ?? []) : []

  const prodOptions = useMemo(() => prods.map((p) => ({ value: p.id, label: p.nom, hint: p.code, group: p.famille ?? undefined, keywords: [p.code ?? ''] })), [prods])
  const clientOptions = useMemo(() => clients.map((c) => ({ value: c.id, label: c.nom, hint: c.code, keywords: [c.code ?? ''] })), [clients])
  const chefOptions = useMemo(() => (users.data ?? []).map((u) => ({ value: u.id, label: `${u.prenom} ${u.nom}` })), [users.data])
  const matOptions = useMemo(() => mats.map((m) => ({ value: m.id, label: m.code ? `${m.code} · ${m.nom}` : m.nom })), [mats])
  const machineOptions = useMemo(() => machines.map((m) => ({ value: m.id, label: m.nom, hint: m.code, keywords: [m.code] })), [machines])
  // Who is on a running operation of another order, so that one person is not given two jobs at once.
  const running = useQuery({ queryKey: ['of', 'busy', id ?? 'new'], queryFn: () => api<{ operateur_id: number; ofs: string[] }[]>('/api/of/operateurs-occupes', { params: { hors_of: edit ? id : undefined } }), retry: false }).data
  const opOptions = useMemo(() => {
    const busy = new Map((Array.isArray(running) ? running : []).map((x) => [x.operateur_id, x.ofs.join(', ')]))
    return operators.map((o) => ({ value: o.id, label: `${o.prenom} ${o.nom}`, ...(busy.has(o.id) ? { hint: t('wo.op.busy', { numero: busy.get(o.id) }) } : {}) }))
  }, [operators, running, t])
  const typeOptions = useMemo(() => optionsFrom([...types.map((x) => x.nom), ...f.ops.map((o) => o.name)], []), [types, f.ops])
  const workshopOptions = useMemo(() => optionsFrom([...machines.map((m) => m.atelier)], f.atelier ? [f.atelier] : []), [machines, f.atelier])
  const prioOptions = PRIORITIES.map((v) => ({ value: v, label: t(`status.priorite.${v}`) }))
  const client = clients.find((c) => c.id === f.client)

  // Whole pieces only: 2,5 or 1e3 are refused with a message, never rounded in silence
  const qtyN = () => { const n = parseNumber(f.qty); return n !== undefined && Number.isInteger(n) && /^\s*\d+\s*$/.test(f.qty) ? n : NaN }
  const pastDue = !!f.due && f.due < isoToday()
  function pickProduct(pid: number | null) {
    const p = prods.find((x) => x.id === pid)
    setSel({})
    setF((s) => ({ ...s, produit: pid, bom: (p?.bom ?? []).map((b) => ({ materiau_id: b.materiau_id, per: Number(b.quantite_par_unite), qty: round(Number(b.quantite_par_unite) * Math.max(0, parseNumber(s.qty) ?? 0)), manual: false })) }))
  }
  // A repeat product: the last order's operations (machines and operators too) can be taken over.
  const past = useQuery({ queryKey: ['of', 'list'], queryFn: () => api<{ id: number; numero: string; produit_id: number; statut: string; operations?: unknown[] }[]>('/api/of?limit=500'), enabled: !edit && f.produit !== null, retry: false })
  const noOps = f.ops.every((o) => !o.name.trim() && o.machine === null && o.opIds.length === 0)
  const last = !edit && noOps && Array.isArray(past.data) ? past.data.find((o) => o.produit_id === f.produit && o.statut !== 'CANCELLED' && (o.operations?.length ?? 0) > 0) : undefined
  async function reuseOps() {
    if (!last) return
    setErr('')
    try {
      const rows = await api<{ operation_nom?: string; nom?: string; machine_id?: number | null; ordre?: number; operateurs?: { id: number; nom?: string; prenom?: string }[] }[]>(`/api/of/${last.id}/operations`)
      if (!rows.length) return
      // People who have left the team are not carried over.
      const active = new Set(operators.map((o) => o.id))
      set('ops', rows.map((x) => ({ name: x.operation_nom ?? x.nom ?? '', machine: x.machine_id ?? null, opIds: (x.operateurs ?? []).map((w) => w.id).filter((i) => active.has(i)) })))
    } catch (e) { setErr((e as Error).message) }
  }
  function setQty(v: string) {
    const n = Math.max(0, parseNumber(v) ?? 0)
    setF((s) => ({ ...s, qty: v, bom: s.bom.map((b) => (b.manual || b.per === null ? b : { ...b, qty: round(b.per * n) })) }))
  }

  const save = useMutation({
    mutationFn: () => {
      const q = qtyN()
      const body: Record<string, unknown> = { produit_id: f.produit, quantite: q, priorite: f.prio, date_echeance: f.due }
      if (f.atelier.trim()) body.atelier = f.atelier.trim()
      if (f.client !== null) body.client_id = f.client
      if (f.chef !== null) body.chef_projet_id = f.chef
      if (f.plan.trim()) body.plan_numero = f.plan.trim()
      if (f.notes.trim()) body.notes = f.notes.trim()
      if (f.subName.trim()) body.sous_traitant = f.subName.trim()
      if (f.subOp.trim()) body.sous_traitant_op = f.subOp.trim()
      const cost = parseNumber(f.subCost); if (cost !== undefined && cost > 0) body.sous_traitant_cout = cost
      body.operations = f.ops.filter((o) => o.name.trim()).map((o, i) => ({ operation_nom: o.name.trim(), ...(o.machine !== null ? { machine_id: o.machine } : {}), operateur_ids: o.opIds, ...(edit ? { ordre: o.ordre ?? i + 1 } : {}) }))
      // Create takes TOTAL material quantities; the full update multiplies per-unit quantities by the order quantity.
      body.bom_overrides = f.bom.flatMap((b) => { const v = parseNumber(b.qty); return b.materiau_id !== null && v !== undefined && v > 0 ? [{ materiau_id: b.materiau_id, quantite_requise: edit ? Math.round((v / (q || 1)) * 1e6) / 1e6 : v }] : [] })
      if (!edit && Object.keys(sel).length) body.selections = sel
      return edit ? api<{ id?: number }>(`/api/of/${id}/full`, { method: 'PUT', body, ifMatch: version }) : api<{ id: number }>('/api/of', { method: 'POST', body })
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['of'] }) },
  })
  async function submit() {
    setErr('')
    const e: Record<string, string> = {}
    if (f.produit === null) e.produit = t('wf.needProduct')
    else if (Number.isNaN(qtyN())) e.qty = t('wf.qtyInteger')
    else if (qtyN() < 1) e.qty = t('wf.needQty')
    else if (!f.due) e.due = t('wf.needDate')
    else {
      const missing = chars.filter((c) => c.required && !sel[c.code]).map((c) => c.code)
      if (missing.length) e.options = t('wf.needOptions', { codes: missing.join(', ') })
    }
    setErrs(e)
    if (Object.keys(e).length) return
    // Without a customer the delivery note and invoice cannot name one: make that a choice, not an oversight.
    if (!edit && f.client === null && !(await ask({ title: t('wf.noClientTitle'), message: t('wf.noClientAsk'), confirmLabel: t('wf.noClientOk'), tone: 'primary' }))) return document.getElementById('of-client')?.focus()
    try { const r = await save.mutateAsync(); draft.clear(); onDone(edit ? id! : (r as { id: number }).id) } catch (x) { setErr((x as Error).message) }
  }
  const upd = (i: number, k: keyof OpRow, v: unknown) => setF((s) => ({ ...s, ops: s.ops.map((o, j) => (j === i ? { ...o, [k]: v } : o)) }))
  const err1 = (k: string) => (errs[k] ? <p className="mt-1 text-sm text-danger">{errs[k]}</p> : null)
  return (
    <div className="space-y-6">
      <DraftBanner draft={draft} onRestore={(s) => {
        // Drafts saved before several operators were possible hold a single `op`.
        const ops = s.f.ops.map((o: OpRow & { op?: number | null }) => ({ ...o, opIds: o.opIds ?? (o.op != null ? [o.op] : []) }))
        setF({ ...s.f, ops }); setSel(s.sel)
      }} />
      <PageHeader back={{ to: '/production/work-orders', label: t('nav.i.workOrders') }} title={edit ? t('wf.titleEdit', { numero: numero ?? `#${id}` }) : t('wf.titleNew')} />
      {edit && <p className="rounded-md bg-warning-bg px-4 py-3 text-warning">{t('wf.editWarn')}</p>}
      <section aria-label={t('wf.header')} className={`${card} grid gap-4 sm:grid-cols-2 lg:grid-cols-3`}>
        <Field label={t('wo.product')} htmlFor="of-prod" className="lg:col-span-2"><SmartSelect id="of-prod" options={prodOptions} value={f.produit} onChange={(v) => pickProduct(v === null ? null : Number(v))} onCreate={(q) => setAskProd(q)} />{err1('produit')}</Field>
        <Field label={t('wo.qty')} htmlFor="of-qty"><input id="of-qty" inputMode="numeric" value={f.qty} onChange={(e) => setQty(e.target.value)} className={`${inputCls} num`} />{err1('qty')}</Field>
        <Field label={t('wo.client')} htmlFor="of-client"><SmartSelect id="of-client" options={clientOptions} value={f.client} clearable loading={clientsLoading} onChange={(v) => set('client', v === null ? null : Number(v))} /></Field>
        <Field label={t('wo.priority')} htmlFor="of-prio"><SmartSelect id="of-prio" options={prioOptions} value={f.prio} onChange={(v) => set('prio', v === null ? 'NORMAL' : String(v))} /></Field>
        <Field label={t('wo.manager')} htmlFor="of-chef"><SmartSelect id="of-chef" options={chefOptions} value={f.chef} clearable loading={users.isLoading} onChange={(v) => set('chef', v === null ? null : Number(v))} />{users.isError && <p className="mt-1 text-sm text-muted">{t('wf.noChef')}</p>}</Field>
        <Field label={t('wo.workshop')} htmlFor="of-atelier"><SmartSelect id="of-atelier" options={workshopOptions} value={f.atelier || null} onChange={(v) => set('atelier', v === null ? '' : String(v))} onCreate={(x) => set('atelier', x)} /></Field>
        <Field label={t('wo.due')} htmlFor="of-due"><DateInput id="of-due" value={f.due} onChange={(e) => set('due', e.target.value)} className={inputCls} />{err1('due')}{pastDue && !errs.due && <p role="alert" className="mt-1 text-sm text-warning">{t('wf.pastDue')}</p>}</Field>
        <Field label={t('wf.plan')} htmlFor="of-plan"><input id="of-plan" value={f.plan} onChange={(e) => set('plan', e.target.value)} className={inputCls} /></Field>
        {client?.alerte_paiement && <p role="alert" className="rounded-md bg-warning-bg px-3 py-2 text-warning sm:col-span-2 lg:col-span-3">{t('wf.clientAlert', { motif: client.alerte_paiement_motif ?? '' })}</p>}
        <Field label={t('wo.notes')} htmlFor="of-notes" className="sm:col-span-2 lg:col-span-3"><textarea id="of-notes" rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} className={inputCls} /></Field>
      </section>
      {chars.length > 0 && (
        <section aria-label={t('wf.options')} className={`${card} grid gap-4 sm:grid-cols-3`}>
          <h2 className="font-semibold sm:col-span-3">{t('wf.options')}</h2>
          {chars.map((c) => <Field key={c.id} label={c.label} htmlFor={`opt-${c.id}`}><SmartSelect id={`opt-${c.id}`} options={c.values.map((v) => ({ value: v.value, label: v.label }))} value={sel[c.code] ?? null} clearable placeholder={t('wf.choose')} onChange={(v) => setSel((s) => { const n = { ...s }; if (v === null) delete n[c.code]; else n[c.code] = String(v); return n })} />{c.required ? null : null}</Field>)}
          {errs.options && <p className="text-sm text-danger sm:col-span-3">{errs.options}</p>}
        </section>
      )}
      <section aria-label={t('wf.ops')} className={card}>
        <h2 className="mb-3 text-base font-semibold">{t('wf.ops')}</h2>
        {last && <button type="button" onClick={() => void reuseOps()} className="mb-3 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-accent">{t('wf.opReuse', { numero: last.numero })}</button>}
        <LineGrid<OpRow> rows={f.ops} minWidth="min-w-[640px]" addLabel={t('wf.opAdd')} removeLabel={t('wf.opRemove')}
          columns={[
            { id: 'name', header: t('wo.op.name'), kind: 'select', options: typeOptions, loading: typesLoading, ariaLabel: t('wo.op.name'), value: (r) => r.name || null },
            { id: 'machine', header: t('wo.op.machine'), kind: 'select', options: machineOptions, loading: machinesLoading, ariaLabel: t('wo.op.machine'), value: (r) => r.machine },
            { id: 'op', header: t('wf.operator'), kind: 'custom', value: (r) => r.opIds.join(','), render: (r, i) => {
              const label = (w: number) => opOptions.find((o) => o.value === w)?.label ?? r.names?.[w] ?? `#${w}`
              return (
                <div>
                  {r.opIds.length > 0 && (
                    <ul className="flex flex-wrap gap-1 px-1 pt-1">
                      {r.opIds.map((w) => (
                        <li key={w} className="inline-flex items-center gap-1 rounded bg-surface-3 py-0.5 ps-2 pe-1 text-sm">{label(w)}
                          <button type="button" aria-label={t('wf.removeOperator', { name: label(w) })} onClick={() => upd(i, 'opIds', r.opIds.filter((x) => x !== w))} className="rounded p-0.5 text-muted hover:bg-danger-bg hover:text-danger"><X size={12} aria-hidden /></button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <SmartSelect variant="cell" dataCell={`${i}:op`} ariaLabel={t('wf.operator')} options={opOptions.filter((o) => !r.opIds.includes(o.value))} loading={opsLoading} value={null}
                    onChange={(v) => { if (v !== null) upd(i, 'opIds', [...r.opIds, Number(v)]) }} />
                </div>
              )
            } },
          ]}
          onAdd={() => setF((s) => ({ ...s, ops: [...s.ops, { name: '', machine: null, opIds: [] }] }))} onRemove={(i) => setF((s) => ({ ...s, ops: s.ops.length > 1 ? s.ops.filter((_, j) => j !== i) : s.ops }))}
          onCell={(i, c, v) => upd(i, c === 'name' ? 'name' : 'machine', c === 'name' ? (v == null ? '' : String(v)) : v == null || v === '' ? null : Number(v))} />
      </section>
      <section aria-label={t('wo.bom')} className={card}>
        <h2 className="mb-1 text-base font-semibold">{t('wo.bom')}</h2>
        <p className="mb-3 text-sm text-muted">{t('wf.bomHint')}</p>
        <LineGrid<BomRow> rows={f.bom} minWidth="min-w-[520px]" addLabel={t('wo.bom.add')} removeLabel={t('wo.bom.remove')} isAuto={(i, c) => c === 'qty' && !f.bom[i]?.manual && f.bom[i]?.per !== null}
          columns={[
            { id: 'materiau_id', header: t('wo.bom.material'), kind: 'select', options: matOptions, loading: matsLoading, ariaLabel: t('wo.bom.material'), onCreate: (row, nom) => { setMatMsg(''); setAskMat({ row, nom }) }, value: (r) => r.materiau_id },
            { id: 'qty', header: t('wo.bom.qty'), kind: 'number', width: 'w-40', align: 'right', ariaLabel: t('wo.bom.qty'), value: (r) => r.qty },
          ]}
          onAdd={() => setF((s) => ({ ...s, bom: [...s.bom, { materiau_id: null, qty: '', per: null, manual: true }] }))} onRemove={(i) => setF((s) => ({ ...s, bom: s.bom.filter((_, j) => j !== i) }))}
          onCell={(i, c, v) => setF((s) => ({ ...s, bom: s.bom.map((r, j) => (j !== i ? r : c === 'materiau_id' ? { ...r, materiau_id: v == null || v === '' ? null : Number(v), manual: true } : { ...r, qty: String(v ?? ''), manual: true })) }))} />
        <Flash text={matMsg} className="mt-3" />
      </section>
      <section aria-label={t('wf.subcontract')} className={`${card} grid gap-4 sm:grid-cols-3`}>
        <Field label={t('wf.subName')} htmlFor="of-sub"><input id="of-sub" value={f.subName} onChange={(e) => set('subName', e.target.value)} className={inputCls} /></Field>
        <Field label={t('wf.subOp')} htmlFor="of-subop"><input id="of-subop" value={f.subOp} onChange={(e) => set('subOp', e.target.value)} className={inputCls} /></Field>
        <Field label={t('wf.subCost')} htmlFor="of-subcost"><input id="of-subcost" inputMode="decimal" value={f.subCost} onChange={(e) => set('subCost', e.target.value)} className={`${inputCls} num`} /></Field>
      </section>
      {askProd !== null && <NewProductDialog key={askProd} nom={askProd} onClose={() => setAskProd(null)}
        onCreated={(pid) => { setAskProd(null); pickProduct(pid); setErrs((e) => { const n = { ...e }; delete n.produit; return n }) }} />}
      {askMat && <NewArticleDialog key={`${askMat.row}:${askMat.nom}`} nom={askMat.nom} ofId={id ?? undefined} onClose={() => setAskMat(null)} onCreated={matCreated} />}
      {err && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 flex justify-end border-t border-line bg-surface px-6 py-3">
        <button type="button" onClick={submit} disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : edit ? t('wf.saveEdit') : t('wf.save')}</button>
      </div>
    </div>
  )
}
