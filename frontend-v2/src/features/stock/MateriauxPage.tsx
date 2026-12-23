import { Flash } from '../../components/Flash'
import { useMemo, useState } from 'react'
import { Plus, ScanLine } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { mayRead } from '../../lib/roles'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { api } from '../../lib/api'
import { money } from '../../lib/format'
import { ScanCountDrawer } from './ScanCountDrawer'
import { optionsFrom } from '../../lib/options'
import { useFournisseurs, useMateriaux, type Materiau } from '../../lib/queries'
import { MovementHistory } from './MovementHistory'

const FORM_ID = 'mat-form'
const UNITS = ['pcs', 'kg', 'm', 'm²', 'm³', 'L', 'boîte', 'rouleau']
const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'
const level = (m: Materiau) => (Number(m.stock_actuel) < 0 ? 'NEG' : Number(m.stock_minimum) > 0 && Number(m.stock_actuel) < Number(m.stock_minimum) ? 'LOW' : 'OK')
type F = { code: string; nom: string; unite: string; stock: string; min: string; fournisseur: string; prix: string; lot: boolean; serial: boolean; valuation: string; rp: string; rq: string }
const empty = (): F => ({ code: '', nom: '', unite: '', stock: '', min: '', fournisseur: '', prix: '', lot: false, serial: false, valuation: 'WAC', rp: '', rq: '' })
const fromMat = (m: Materiau & Record<string, unknown>): F => ({
  code: m.code ?? '', nom: m.nom, unite: m.unite ?? '', stock: '', min: m.stock_minimum == null ? '' : String(m.stock_minimum), fournisseur: m.fournisseur ?? '',
  prix: m.prix_unitaire == null ? '' : String(m.prix_unitaire), lot: !!m.lot_enabled, serial: !!m.serial_enabled, valuation: String(m.valuation_method ?? 'WAC'),
  rp: m.reorder_point == null ? '' : String(m.reorder_point), rq: m.reorder_qty == null ? '' : String(m.reorder_qty),
})
const n = (s: string) => parseNumber(s) ?? 0

export function MateriauxPage() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useMateriaux()
  const { data: fournisseurs = [] } = useFournisseurs(mayRead(['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER', 'FINANCE']))
  const [open, setOpen] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [currentId, setCurrentId] = useState<number | null>(null)
  const [f, setF] = useState<F>(empty())
  const [errs, setErrs] = useState({ nom: '', unite: '' })
  const [err, setErr] = useState('')
  const [mv, setMv] = useState({ type: 'ENTREE', qty: '', motif: '', ref: '', lot: '', cost: '' })
  const [mvErr, setMvErr] = useState('')
  const [mvOk, setMvOk] = useState('')
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const current = data?.find((m) => m.id === currentId) ?? null
  const refresh = () => { qc.invalidateQueries({ queryKey: ['movements'] }); qc.invalidateQueries({ queryKey: ['materiaux'] }); qc.invalidateQueries({ queryKey: ['inventory'] }) }
  const save = useMutation({
    mutationFn: () => (currentId
      ? api(`/api/materiaux/${currentId}`, { method: 'PUT', body: { nom: f.nom.trim(), unite: f.unite, stock_minimum: n(f.min), fournisseur: f.fournisseur || null, prix_unitaire: n(f.prix), lot_enabled: f.lot, serial_enabled: f.serial, valuation_method: f.valuation, reorder_point: n(f.rp), reorder_qty: n(f.rq) } })
      : api('/api/materiaux', { method: 'POST', body: { code: f.code.trim(), nom: f.nom.trim(), unite: f.unite, stock_actuel: n(f.stock), stock_minimum: n(f.min), fournisseur: f.fournisseur || null, prix_unitaire: n(f.prix), lot_enabled: f.lot, serial_enabled: f.serial, valuation_method: f.valuation, reorder_point: n(f.rp), reorder_qty: n(f.rq) } })),
    onSuccess: refresh,
  })
  const move = useMutation({ mutationFn: (body: Record<string, unknown>) => api<{ stock_avant: number; stock_apres: number }>('/api/materiaux/mouvement', { method: 'POST', body }), onSuccess: refresh })

  const units = useMemo(() => optionsFrom((data ?? []).map((m) => m.unite), [...UNITS, ...(f.unite ? [f.unite] : [])]), [data, f.unite])
  const supplierOptions = useMemo(() => optionsFrom(fournisseurs.map((x) => x.nom), f.fournisseur ? [f.fournisseur] : []), [fournisseurs, f.fournisseur])
  const lowCount = (data ?? []).filter((m) => level(m) === 'LOW').length
  const fmt = (v: number | null | undefined) => (v ? money(Number(v), 'TND', i18n.language) : '—')
  const levelLabel = (v: string | number) => t(`mat.level.${v}`)

  const columns: Col<Materiau>[] = [
    { id: 'code', header: t('mat.code'), accessor: (m) => m.code },
    { id: 'nom', header: t('mat.name'), accessor: (m) => m.nom, cell: (m) => <span className="font-medium">{m.nom}</span> },
    { id: 'unite', header: t('mat.unit'), accessor: (m) => m.unite },
    { id: 'stock', header: t('mat.stock'), numeric: true, accessor: (m) => Number(m.stock_actuel) },
    { id: 'min', header: t('mat.min'), numeric: true, accessor: (m) => Number(m.stock_minimum) },
    { id: 'niveau', header: t('mat.level'), accessor: (m) => level(m), cell: (m) => <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${level(m) !== 'OK' ? 'bg-danger-bg text-danger' : 'bg-success-bg text-success'}`}>{levelLabel(level(m))}</span> },
    { id: 'wac', header: t('mat.avgCost'), numeric: true, accessor: (m) => Number(m.prix_wac ?? m.prix_unitaire), cell: (m) => fmt(m.prix_wac ?? m.prix_unitaire) },
    { id: 'fournisseur', header: t('mat.supplier'), accessor: (m) => m.fournisseur },
  ]
  const reset = () => { setErrs({ nom: '', unite: '' }); setErr(''); setMvErr(''); setMvOk(''); setMv({ type: 'ENTREE', qty: '', motif: '', ref: '', lot: '', cost: '' }) }
  const openNew = () => { reset(); setCurrentId(null); setF(empty()); setOpen(true) }
  const openRow = (m: Materiau) => { reset(); setCurrentId(m.id); setF(fromMat(m as Materiau & Record<string, unknown>)); setOpen(true) }
  // ?m=<id> (from search, the dashboard) opens that material once the list is in.
  const [params, setParams] = useSearchParams()
  const wanted = params.get('m')
  // ?scan=1 (from the stock dashboard) opens the count.
  const scanning = scanOpen || params.has('scan')
  const onScanChange = (o: boolean) => { setScanOpen(o); if (!o && params.has('scan')) setParams({}, { replace: true }) }
  const [handled, setHandled] = useState<string | null>(null)
  const linked = wanted && wanted !== handled ? data?.find((m) => String(m.id) === wanted) : undefined
  if (linked) { setHandled(wanted); openRow(linked) }
  if (!wanted && handled) setHandled(null)   // so the same link works again later
  const onOpenChange = (o: boolean) => { setOpen(o); if (!o && wanted) setParams({}, { replace: true }) }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (!f.nom.trim()) return setErrs({ nom: t('mat.nameRequired'), unite: '' })
    if (!f.unite) return setErrs({ nom: '', unite: t('mat.unitRequired') })
    setErrs({ nom: '', unite: '' })
    if (currentId && mv.qty.trim()) return setErr(t('mat.movePending'))
    try { await save.mutateAsync(); setOpen(false) } catch (x) { setErr((x as Error).message) }
  }
  async function submitMove() {
    setMvErr(''); setMvOk('')
    const qty = parseNumber(mv.qty)
    if (qty === undefined || (mv.type !== 'AJUSTEMENT' && qty <= 0)) return setMvErr(t('mat.needQty'))
    if (mv.type === 'SORTIE' && current && qty > Number(current.stock_actuel)) return setMvErr(t('mat.notEnough', { stock: current.stock_actuel }))
    const body: Record<string, unknown> = { materiau_id: currentId, type: mv.type, quantite: qty }
    if (mv.motif.trim()) body.motif = mv.motif.trim()
    if (mv.ref.trim()) body.reference = mv.ref.trim()
    if (mv.lot.trim()) body.lot_number = mv.lot.trim()
    const cost = parseNumber(mv.cost); if (cost !== undefined) body.unit_cost = cost
    try { const r = await move.mutateAsync(body); setMvOk(t('mat.moved', { before: r.stock_avant, after: r.stock_apres })); setMv((s) => ({ ...s, qty: '', motif: '', ref: '', lot: '', cost: '' })) } catch (x) { setMvErr((x as Error).message) }
  }
  const moveOptions = ['ENTREE', 'SORTIE', 'AJUSTEMENT'].map((v) => ({ value: v, label: t(`mat.move.${v}`) }))

  return (
    <div>
      <PageHeader title={t('nav.i.materials')} subtitle={lowCount > 0 ? t('mat.lowCount', { n: lowCount }) : undefined}
        actions={<div className="flex flex-wrap gap-2"><button type="button" onClick={() => setScanOpen(true)} className={`${btn} inline-flex items-center gap-2`}><ScanLine size={16} aria-hidden />{t('mat.scan.open')}</button><button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('mat.new')}</button></div>} />
      <ScanCountDrawer open={scanning} onOpenChange={onScanChange} mats={data ?? []} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="materiaux" rows={data ?? []} columns={columns} getRowId={(m) => m.id} loading={isLoading} onRowClick={openRow} exportName="articles"
          empty={{ text: t('empty.materials'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.materials')}</button> }}
          facets={[{ id: 'niveau', label: t('mat.filterLevel'), accessor: (m) => level(m), format: levelLabel }, { id: 'fournisseur', label: t('mat.filterSupplier'), accessor: (m) => m.fournisseur }]} />
      )}
      <Drawer open={open} onOpenChange={onOpenChange} title={currentId ? (current?.nom ?? t('mat.edit')) : t('mat.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM_ID} disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <div className="space-y-8">
            <form id={FORM_ID} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
              {!currentId && <Field label={t('mat.code')} htmlFor="m-code"><input id="m-code" value={f.code} onChange={(e) => set('code', e.target.value)} className={`${inputCls} num`} placeholder="MAT-…" /></Field>}
              <Field label={t('mat.name')} htmlFor="m-nom" className={currentId ? 'sm:col-span-2' : ''}><input id="m-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} autoFocus />{errs.nom && <p className="mt-1 text-sm text-danger">{errs.nom}</p>}</Field>
              <Field label={t('mat.unit')} htmlFor="m-unite"><SmartSelect id="m-unite" options={units} value={f.unite || null} onChange={(v) => set('unite', v === null ? '' : String(v))} onCreate={(x) => set('unite', x)} />{errs.unite && <p className="mt-1 text-sm text-danger">{errs.unite}</p>}</Field>
              <Field label={t('mat.supplier')} htmlFor="m-four"><SmartSelect id="m-four" options={supplierOptions} value={f.fournisseur || null} clearable onChange={(v) => set('fournisseur', v === null ? '' : String(v))} /></Field>
              {!currentId && <Field label={t('mat.initialStock')} htmlFor="m-stock"><input id="m-stock" inputMode="decimal" value={f.stock} onChange={(e) => set('stock', e.target.value)} className={`${inputCls} num`} /></Field>}
              <Field label={t('mat.min')} htmlFor="m-min"><input id="m-min" inputMode="decimal" value={f.min} onChange={(e) => set('min', e.target.value)} className={`${inputCls} num`} /></Field>
              <Field label={t('mat.price')} htmlFor="m-prix"><input id="m-prix" inputMode="decimal" value={f.prix} onChange={(e) => set('prix', e.target.value)} className={`${inputCls} num`} /></Field>
              <Field label={t('mat.valuation')} htmlFor="m-val"><SmartSelect id="m-val" options={['WAC', 'FIFO'].map((v) => ({ value: v, label: v }))} value={f.valuation} onChange={(v) => set('valuation', v === null ? 'WAC' : String(v))} /></Field>
              <Field label={t('mat.reorderPoint')} htmlFor="m-rp"><input id="m-rp" inputMode="decimal" value={f.rp} onChange={(e) => set('rp', e.target.value)} className={`${inputCls} num`} /></Field>
              <Field label={t('mat.reorderQty')} htmlFor="m-rq"><input id="m-rq" inputMode="decimal" value={f.rq} onChange={(e) => set('rq', e.target.value)} className={`${inputCls} num`} /></Field>
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.lot} onChange={(e) => set('lot', e.target.checked)} />{t('mat.lot')}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.serial} onChange={(e) => set('serial', e.target.checked)} />{t('mat.serial')}</label>
              {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            </form>
            {currentId && current && (
              <section className="border-t border-line pt-5">
                <h3 className="mb-1 font-semibold">{t('mat.movement')}</h3>
                <p className="mb-3 text-muted">{t('mat.current', { qty: current.stock_actuel, unit: current.unite ?? '' })}</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t('mat.moveType')} htmlFor="mv-type"><SmartSelect id="mv-type" options={moveOptions} value={mv.type} onChange={(v) => setMv((s) => ({ ...s, type: v === null ? 'ENTREE' : String(v) }))} /></Field>
                  <Field label={t('mat.moveQty')} htmlFor="mv-qty"><input id="mv-qty" inputMode="decimal" value={mv.qty} onChange={(e) => setMv((s) => ({ ...s, qty: e.target.value }))} className={`${inputCls} num`} /></Field>
                  <Field label={t('mat.moveReason')} htmlFor="mv-motif" className="sm:col-span-2"><input id="mv-motif" value={mv.motif} onChange={(e) => setMv((s) => ({ ...s, motif: e.target.value }))} className={inputCls} /></Field>
                  <Field label={t('mat.moveRef')} htmlFor="mv-ref"><input id="mv-ref" value={mv.ref} onChange={(e) => setMv((s) => ({ ...s, ref: e.target.value }))} className={inputCls} /></Field>
                  {mv.type === 'ENTREE' && <Field label={t('mat.moveCost')} htmlFor="mv-cost"><input id="mv-cost" inputMode="decimal" value={mv.cost} onChange={(e) => setMv((s) => ({ ...s, cost: e.target.value }))} className={`${inputCls} num`} /></Field>}
                  {f.lot && <Field label={t('mat.moveLot')} htmlFor="mv-lot"><input id="mv-lot" value={mv.lot} onChange={(e) => setMv((s) => ({ ...s, lot: e.target.value }))} className={inputCls} /></Field>}
                </div>
                <Flash text={mvOk} className="mt-3" />
                {mvErr && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{mvErr}</p>}
                <button type="button" onClick={submitMove} disabled={move.isPending} className={`${btn} mt-4`}>{t('mat.moveSave')}</button>
                {currentId && <MovementHistory materialId={currentId} unit={f.unite} />}
              </section>
            )}
          </div>
        )}
      </Drawer>
    </div>
  )
}
