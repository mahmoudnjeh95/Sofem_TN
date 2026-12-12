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
import { parseNumber } from '../../components/line-grid/gridLogic'
import { api } from '../../lib/api'
import { fmtDate } from '../../lib/format'

type WH = { id: number; code: string; nom: string; adresse?: string | null; is_default?: boolean; nb_bins?: number; qte_totale?: number }
type Bin = { id: number; code: string; zone?: string | null; description?: string | null; qte?: number }
type Quant = { id: number; materiau_code: string; materiau_nom: string; unite?: string; quantity: number; lot_number?: string | null; warehouse_code: string; bin_code?: string | null }
type Trace = { lot: string; total_on_hand: number; quants: { quantity: number; materiau_nom: string; warehouse_code: string; bin_code?: string | null }[]; moves: { type: string; quantity: number; created_at: string; from_wh?: string | null; to_wh?: string | null; user_nom?: string | null }[] }
const FORM = 'wh-form'
const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const sect = 'rounded-xl border border-line bg-surface p-4'

export function WarehousesPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const { data, error, refetch, isLoading } = useQuery({ queryKey: ['warehouses'], queryFn: () => api<WH[]>('/api/warehouses') })
  const { data: quants = [] } = useQuery({ queryKey: ['warehouses', 'overview'], queryFn: () => api<Quant[]>('/api/warehouses/stock/overview') })
  const [creating, setCreating] = useState(false)
  const [f, setF] = useState({ code: '', nom: '', adresse: '', def: false })
  const [fErr, setFErr] = useState('')
  const [sel, setSel] = useState<WH | null>(null)
  const refresh = () => { qc.invalidateQueries({ queryKey: ['warehouses'] }); qc.invalidateQueries({ queryKey: ['inventory'] }) }
  const create = useMutation({ mutationFn: () => api('/api/warehouses', { method: 'POST', body: { code: f.code.trim().toUpperCase(), nom: f.nom.trim(), adresse: f.adresse.trim() || null, is_default: f.def } }), onSuccess: refresh })

  const [lot, setLot] = useState('')
  const [trace, setTrace] = useState<Trace | null>(null)
  const [traceErr, setTraceErr] = useState('')
  async function runTrace() {
    setTraceErr(''); setTrace(null)
    if (!lot.trim()) return
    try { setTrace(await api<Trace>(`/api/warehouses/lots/trace?lot=${encodeURIComponent(lot.trim())}`)) } catch (x) { setTraceErr((x as Error).message) }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setFErr('')
    if (!f.code.trim() || !f.nom.trim()) return setFErr(t('wh.codeRequired'))
    try { await create.mutateAsync(); setCreating(false) } catch (x) { setFErr((x as Error).message) }
  }
  const columns: Col<WH>[] = [
    { id: 'code', header: t('wh.code'), accessor: (w) => w.code },
    { id: 'nom', header: t('wh.name'), accessor: (w) => w.nom, cell: (w) => <span className="font-medium">{w.nom}{w.is_default && <span className="ml-2 rounded-full bg-accent-bg px-2 py-0.5 text-xs font-semibold text-accent">{t('wh.default')}</span>}</span> },
    { id: 'adresse', header: t('wh.address'), accessor: (w) => w.adresse },
    { id: 'bins', header: t('wh.bins'), numeric: true, accessor: (w) => Number(w.nb_bins ?? 0) },
    { id: 'qte', header: t('wh.totalQty'), numeric: true, accessor: (w) => Number(w.qte_totale ?? 0) },
  ]
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.warehouses')} actions={<button type="button" onClick={() => { setF({ code: '', nom: '', adresse: '', def: false }); setFErr(''); setCreating(true) }} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('wh.new')}</button>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : <DataTable id="warehouses" rows={data ?? []} columns={columns} getRowId={(w) => w.id} loading={isLoading} onRowClick={setSel} exportName="entrepots" />}
      <section className={sect}>
        <h2 className="mb-3 font-semibold">{t('wh.traceTitle')}</h2>
        <div className="flex gap-3"><input value={lot} onChange={(e) => setLot(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') runTrace() }} placeholder={t('wh.tracePlaceholder')} aria-label={t('wh.tracePlaceholder')} className={`${inputCls} min-w-0 flex-1 sm:max-w-xs`} /><button type="button" onClick={runTrace} className={`${btn} shrink-0`}>{t('wh.trace')}</button></div>
        {traceErr && <p role="alert" className="mt-3 text-danger">{traceErr}</p>}
        {trace && (trace.quants.length === 0 ? <p className="mt-3 text-muted">{t('wh.traceNone')}</p> : (
          <div className="mt-3 space-y-3">
            <p className="font-medium">{t('wh.traceTotal', { qty: trace.total_on_hand })}</p>
            <ul>{trace.quants.map((q, i) => <li key={i} className="flex justify-between border-t border-line py-1.5"><span>{q.materiau_nom}</span><span className="num text-muted">{q.warehouse_code}{q.bin_code ? ` / ${q.bin_code}` : ''} · {q.quantity}</span></li>)}</ul>
            {trace.moves.length > 0 && <><h3 className="font-semibold">{t('wh.traceMoves')}</h3><ul>{trace.moves.map((m, i) => <li key={i} className="flex justify-between border-t border-line py-1.5"><span>{m.type} {m.from_wh ?? ''}{m.to_wh ? ` → ${m.to_wh}` : ''}</span><span className="num text-muted">{m.quantity} · {fmtDate(m.created_at)}{m.user_nom ? ` · ${m.user_nom}` : ''}</span></li>)}</ul></>}
          </div>
        ))}
      </section>
      <Drawer open={creating} onOpenChange={setCreating} title={t('wh.new')}
        footer={<><button type="button" onClick={() => setCreating(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{create.isPending ? t('common.saving') : t('common.save')}</button></>}>
        <form id={FORM} onSubmit={submit} className="space-y-4" noValidate>
          <Field label={t('wh.code')} htmlFor="w-code"><input id="w-code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className={inputCls} /></Field>
          <Field label={t('wh.name')} htmlFor="w-nom"><input id="w-nom" value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} className={inputCls} /></Field>
          <Field label={t('wh.address')} htmlFor="w-adr"><input id="w-adr" value={f.adresse} onChange={(e) => setF({ ...f, adresse: e.target.value })} className={inputCls} /></Field>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.def} onChange={(e) => setF({ ...f, def: e.target.checked })} />{t('wh.default')}</label>
          {fErr && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{fErr}</p>}
        </form>
      </Drawer>
      <Drawer open={!!sel} onOpenChange={(o) => { if (!o) setSel(null) }} title={sel?.nom ?? ''} width="max-w-2xl">
        {sel && <WarehouseDetail wh={sel} all={data ?? []} quants={quants.filter((q) => q.warehouse_code === sel.code)} onChanged={refresh} />}
      </Drawer>
    </div>
  )
}

function WarehouseDetail({ wh, all, quants, onChanged }: { wh: WH; all: WH[]; quants: Quant[]; onChanged: () => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const { data: bins = [] } = useQuery({ queryKey: ['warehouses', wh.id, 'bins'], queryFn: () => api<Bin[]>(`/api/warehouses/${wh.id}/bins`) })
  const [b, setB] = useState({ code: '', zone: '', description: '' })
  const [bErr, setBErr] = useState('')
  const addBin = useMutation({ mutationFn: () => api(`/api/warehouses/${wh.id}/bins`, { method: 'POST', body: { code: b.code.trim(), ...(b.zone.trim() ? { zone: b.zone.trim() } : {}), ...(b.description.trim() ? { description: b.description.trim() } : {}) } }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['warehouses'] }); setB({ code: '', zone: '', description: '' }) } })
  async function submitBin() { setBErr(''); if (!b.code.trim()) return setBErr(t('wh.codeRequired')); try { await addBin.mutateAsync() } catch (x) { setBErr((x as Error).message) } }

  const [tq, setTq] = useState<Quant | null>(null)
  const [tf, setTf] = useState<{ qty: string; wh: number | null; bin: number | null; lot: string }>({ qty: '', wh: null, bin: null, lot: '' })
  const [tErr, setTErr] = useState('')
  const [tOk, setTOk] = useState('')
  const { data: destBins = [], isLoading: destLoading } = useQuery({ queryKey: ['warehouses', tf.wh, 'bins'], queryFn: () => api<Bin[]>(`/api/warehouses/${tf.wh}/bins`), enabled: tf.wh !== null })
  const whOptions = useMemo(() => all.map((w) => ({ value: w.id, label: `${w.nom} (${w.code})` })), [all])
  const binOptions = destBins.map((x) => ({ value: x.id, label: x.zone ? `${x.code} · ${x.zone}` : x.code }))
  const transfer = useMutation({ mutationFn: (body: Record<string, unknown>) => api('/api/warehouses/quants/transfer', { method: 'POST', body }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['warehouses'] }); onChanged() } })
  async function submitTransfer() {
    setTErr(''); setTOk('')
    const q = parseNumber(tf.qty)
    if (!tq || q === undefined || q <= 0) return setTErr(t('wh.needQty'))
    if (q > Number(tq.quantity)) return setTErr(t('wh.tooMuch', { max: tq.quantity }))
    const body: Record<string, unknown> = { quant_id: tq.id, quantity: q }
    if (tf.wh !== null) body.to_warehouse_id = tf.wh
    if (tf.bin !== null) body.to_bin_id = tf.bin
    if (tf.lot.trim()) body.to_lot = tf.lot.trim()
    try { await transfer.mutateAsync(body); setTOk(t('wh.transferred')); setTq(null) } catch (x) { setTErr((x as Error).message) }
  }
  return (
    <div className="space-y-8">
      <section>
        <h3 className="mb-2 font-semibold">{t('wh.bins')}</h3>
        {bins.length === 0 ? <p className="text-muted">{t('wh.noBins')}</p> : <ul>{bins.map((x) => <li key={x.id} className="flex justify-between border-t border-line py-1.5"><span className="font-medium">{x.code}{x.zone ? <span className="ml-2 text-muted">{x.zone}</span> : null}</span><span className="num text-muted">{x.qte ?? 0}</span></li>)}</ul>}
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label={t('wh.binCode')} htmlFor="b-code"><input id="b-code" value={b.code} onChange={(e) => setB({ ...b, code: e.target.value })} className={inputCls} /></Field>
          <Field label={t('wh.zone')} htmlFor="b-zone"><input id="b-zone" value={b.zone} onChange={(e) => setB({ ...b, zone: e.target.value })} className={inputCls} /></Field>
          <button type="button" onClick={submitBin} className={btn}>{t('wh.addBin')}</button>
        </div>
        {bErr && <p role="alert" className="mt-2 text-danger">{bErr}</p>}
      </section>
      <section>
        <h3 className="mb-2 font-semibold">{t('wh.stockHere')}</h3>
        {tOk && <p role="status" className="mb-3 rounded-md bg-success-bg px-3 py-2 text-success">{tOk}</p>}
        {quants.length === 0 ? <p className="text-muted">{t('wh.noStock')}</p> : (
          <table className="stack-phone w-full"><thead><tr className="text-left text-sm text-muted"><th className="py-1 font-medium">{t('atp.item')}</th><th className="py-1 font-medium">{t('wh.lot')}</th><th className="py-1 font-medium">{t('wh.bin')}</th><th className="py-1 text-right font-medium">{t('inv.qty')}</th><th /></tr></thead>
            <tbody>{quants.map((q) => <tr key={q.id} className="border-t border-line"><td className="py-1.5">{q.materiau_nom}</td><td className="py-1.5">{q.lot_number ?? ''}</td><td className="py-1.5">{q.bin_code ?? ''}</td><td className="num py-1.5 text-right">{q.quantity} {q.unite}</td><td className="py-1.5 text-right"><button type="button" onClick={() => { setTq(q); setTf({ qty: '', wh: null, bin: null, lot: '' }); setTErr(''); setTOk('') }} className="rounded-md border border-line px-3 py-1 text-sm hover:border-accent">{t('wh.transfer')}</button></td></tr>)}</tbody></table>
        )}
      </section>
      {tq && (
        <section className={sect}>
          <h3 className="mb-3 font-semibold">{t('wh.transferTitle')} — {tq.materiau_nom}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('wh.transferQty')} htmlFor="t-qty"><input id="t-qty" inputMode="decimal" value={tf.qty} onChange={(e) => setTf({ ...tf, qty: e.target.value })} className={`${inputCls} num`} /></Field>
            <Field label={t('wh.toWarehouse')} htmlFor="t-wh"><SmartSelect id="t-wh" options={whOptions} value={tf.wh} clearable onChange={(v) => setTf({ ...tf, wh: v === null ? null : Number(v), bin: null })} /></Field>
            <Field label={t('wh.toBin')} htmlFor="t-bin"><SmartSelect id="t-bin" options={binOptions} value={tf.bin} clearable loading={destLoading} onChange={(v) => setTf({ ...tf, bin: v === null ? null : Number(v) })} /></Field>
            <Field label={t('wh.toLot')} htmlFor="t-lot"><input id="t-lot" value={tf.lot} onChange={(e) => setTf({ ...tf, lot: e.target.value })} className={inputCls} /></Field>
          </div>
          {tErr && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{tErr}</p>}
          <button type="button" onClick={submitTransfer} disabled={transfer.isPending} className="mt-4 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('wh.transferSave')}</button>
        </section>
      )}
    </div>
  )
}
