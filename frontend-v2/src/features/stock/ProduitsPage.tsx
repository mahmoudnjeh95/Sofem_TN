import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Flash } from '../../components/Flash'
import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { ProductStock } from '../../components/ProductStock'
import { SmartSelect } from '../../components/smart-select'
import { LineGrid } from '../../components/line-grid/LineGrid'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { ApiError, api } from '../../lib/api'
import { money, fmtDate } from '../../lib/format'
import { optionsFrom } from '../../lib/options'
import { useMateriaux, useSettingsFlat } from '../../lib/queries'
import { NewArticleDialog } from '../../components/NewArticleDialog'

type BomLine = { materiau_id: number; materiau_nom?: string; quantite_par_unite: number }
type Prod = { id: number; code: string; nom: string; a_completer?: boolean | null; unite?: string | null; prix_vente_ht?: number | null; famille?: string | null; taux_tva?: number | null; soumis_fodec?: boolean | null; est_service?: boolean | null; materiau_id?: number | null; description?: string | null; bom?: BomLine[] }
type Hist = { id: number; price_ancien: number; price_nouveau: number; date_changement: string; reason_change?: string | null; changed_by_nom?: string | null }
type F = { code: string; nom: string; famille: string; unite: string; prix: string; description: string; materiau: number | null; tva: string; fodec: boolean; service: boolean }
const UNITS = ['pièce', 'pcs', 'kg', 'm', 'm²', 'm³', 'L', 'lot']
const FORM = 'prd-form'
type OpenDoc = { type: 'DEVIS' | 'COMMANDE' | 'BL'; ligne_id: number; id: number; numero: string; client?: string | null; quantite: number; prix_unitaire_ht: number; au_catalogue: boolean }
const docKey = (d: OpenDoc) => `${d.type}-${d.ligne_id}`
const empty = (): F => ({ code: '', nom: '', famille: '', unite: '', prix: '', description: '', materiau: null, tva: '', fodec: true, service: false })
const fromProd = (p: Prod): F => ({ code: p.code, nom: p.nom, famille: p.famille ?? '', unite: p.unite ?? '', prix: p.prix_vente_ht == null ? '' : String(p.prix_vente_ht), description: p.description ?? '', materiau: p.materiau_id ?? null, tva: p.taux_tva == null ? '' : String(p.taux_tva), fodec: p.soumis_fodec !== false, service: !!p.est_service })
type BomRow = { materiau_id: number | null; qty: string }
const bomRows = (p: Prod): BomRow[] => (p.bom ?? []).map((b) => ({ materiau_id: b.materiau_id, qty: String(b.quantite_par_unite) }))

export function ProduitsPage() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['produits', 'full'], queryFn: () => api<Prod[]>('/api/produits') })
  const { data: mats = [], isLoading: matsLoading } = useMateriaux()
  const { data: settings } = useSettingsFlat()
  const manual = String(settings?.produit_code_mode ?? 'AUTO').toUpperCase() === 'MANUAL'
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<Prod | null>(null)
  const [f, setF] = useState<F>(empty())
  const [err, setErr] = useState('')
  const [nameErr, setNameErr] = useState('')
  const [reason, setReason] = useState('')
  const [rows, setRows] = useState<BomRow[]>([])
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const refresh = () => { qc.invalidateQueries({ queryKey: ['produits'] }) }
  // ?edit=<id>: opened from an order whose new article was just added to the catalogue — open its sheet.
  // Opened once per link (closing the drawer does not reopen it).
  const [params] = useSearchParams()
  const editParam = Number(params.get('edit')) || null
  const [linkOpened, setLinkOpened] = useState<number | null>(null)
  const linked = editParam && editParam !== linkOpened ? data?.find((x) => x.id === editParam) : undefined
  if (linked) {
    setLinkOpened(linked.id); setCur(linked); setF(fromProd(linked)); setRows(bomRows(linked)); setErr(''); setNameErr(''); setReason(''); setTicks({}); setOpen(true)
  }

  const units = useMemo(() => optionsFrom((data ?? []).map((p) => p.unite), [...UNITS, ...(f.unite ? [f.unite] : [])]), [data, f.unite])
  const families = useMemo(() => optionsFrom((data ?? []).map((p) => p.famille), f.famille ? [f.famille] : []), [data, f.famille])
  const matOptions = useMemo(() => mats.map((m) => ({ value: m.id, label: m.code ? `${m.code} · ${m.nom}` : m.nom })), [mats])
  const price = parseNumber(f.prix)
  const priceChanged = !!cur && price !== undefined && price !== Number(cur.prix_vente_ht ?? 0)

  // Open sales lines the new price can be carried to; those still at the old catalogue price are ticked to begin with.
  const newPrice = priceChanged && price > 0
  const openDocs = useQuery({ queryKey: ['produits', cur?.id, 'documents'], queryFn: () => api<OpenDoc[]>(`/api/produits/${cur!.id}/prix/documents`), enabled: open && newPrice, retry: false, staleTime: 0 })
  const docs = newPrice && Array.isArray(openDocs.data) ? openDocs.data : []
  const ticked = docs.filter((d) => ticks[docKey(d)] ?? d.au_catalogue)

  // Complete component lines; a half-filled line is refused rather than dropped.
  const bom = rows.flatMap((r) => { const q = parseNumber(r.qty); return r.materiau_id !== null && q !== undefined && q > 0 ? [{ materiau_id: r.materiau_id, quantite_par_unite: q }] : [] })
  const bomIncomplete = bom.length !== rows.filter((r) => r.materiau_id !== null || r.qty.trim() !== '').length
  const bomChanged = JSON.stringify(bom) !== JSON.stringify((cur?.bom ?? []).map((b) => ({ materiau_id: b.materiau_id, quantite_par_unite: Number(b.quantite_par_unite) })))
  const saveBom = (id: number) => (bomChanged ? api(`/api/produits/${id}/bom`, { method: 'PUT', body: bom }) : undefined)

  const save = useMutation({
    mutationFn: async () => {
      const tva = parseNumber(f.tva)
      if (!cur) {
        const body: Record<string, unknown> = { nom: f.nom.trim(), unite: f.unite || undefined, prix_vente_ht: price ?? 0, soumis_fodec: f.fodec, est_service: f.service }
        if (f.famille) body.famille = f.famille
        if (f.description.trim()) body.description = f.description.trim()
        if (f.materiau !== null && !f.service) body.materiau_id = f.materiau
        if (tva !== undefined) body.taux_tva = tva
        if (manual) body.code_manuel = f.code.trim()
        const created = await api<{ id: number; code?: string }>('/api/produits', { method: 'POST', body })
        try { await saveBom(created.id) } catch (x) {
          // The product exists now: keep its sheet open in edit mode so a retry does not create it twice.
          setCur({ id: created.id, code: created.code ?? '', nom: f.nom.trim(), prix_vente_ht: price ?? 0, bom: [] })
          refresh()
          throw x
        }
        return
      }
      await api(`/api/produits/${cur.id}`, { method: 'PUT', body: { nom: f.nom.trim(), description: f.description, unite: f.unite || null, famille: f.famille || null, materiau_id: f.service ? null : f.materiau, taux_tva: tva ?? null, soumis_fodec: f.fodec, est_service: f.service } })
      if (priceChanged) await api(`/api/produits/${cur.id}/prix?new_price=${price}&reason=${encodeURIComponent(reason.trim())}`, { method: 'PUT' })
      if (ticked.length) await api(`/api/produits/${cur.id}/prix/appliquer`, { method: 'POST', body: ticked.map((d) => ({ type: d.type, ligne_id: d.ligne_id })) })
      await saveBom(cur.id)
    },
    onSuccess: () => qc.invalidateQueries(),   // the sales documents may have changed too
  })
  const openNew = () => { setCur(null); setF(empty()); setRows([]); setErr(''); setNameErr(''); setReason(''); setTicks({}); setOpen(true) }
  const openRow = (p: Prod) => { setCur(p); setF(fromProd(p)); setRows(bomRows(p)); setErr(''); setNameErr(''); setReason(''); setTicks({}); setOpen(true) }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (!f.nom.trim()) return setNameErr(t('prd.nameRequired'))
    setNameErr('')
    if (bomIncomplete) return setErr(t('prd.bomIncomplete'))
    try { await save.mutateAsync(); setOpen(false) } catch (x) { setErr((x as Error).message) }
  }
  const fmt = (v: number | null | undefined) => money(Number(v ?? 0), 'TND', i18n.language)
  const columns: Col<Prod>[] = [
    { id: 'code', header: t('prd.code'), accessor: (p) => p.code },
    { id: 'nom', header: t('prd.name'), accessor: (p) => p.nom, cell: (p) => <span className="font-medium">{p.nom}{p.a_completer && <span className="ms-2 rounded bg-accent-bg px-1.5 py-0.5 text-xs font-normal text-accent">{t('prd.toComplete')}</span>}</span> },
    { id: 'famille', header: t('prd.family'), accessor: (p) => p.famille },
    { id: 'unite', header: t('prd.unit'), accessor: (p) => p.unite },
    { id: 'prix', header: t('prd.price'), numeric: true, accessor: (p) => Number(p.prix_vente_ht ?? 0), cell: (p) => fmt(p.prix_vente_ht) },
    { id: 'tva', header: t('prd.vat'), numeric: true, accessor: (p) => (p.taux_tva == null ? null : Number(p.taux_tva)) },
    { id: 'bom', header: t('prd.components'), numeric: true, accessor: (p) => p.bom?.length ?? 0 },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.products')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('prd.new')}</button>} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="produits" rows={data ?? []} columns={columns} getRowId={(p) => p.id} loading={isLoading} onRowClick={openRow} exportName="produits"
          initialFacets={params.has('incomplete') ? { a_completer: t('prd.toComplete') } : undefined}
          empty={{ text: t('empty.products'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.products')}</button> }}
          facets={[{ id: 'famille', label: t('prd.filterFamily'), accessor: (p) => p.famille },
            { id: 'a_completer', label: t('prd.filterToComplete'), accessor: (p) => (p.a_completer ? t('prd.toComplete') : t('prd.complete')) }]} />
      )}
      <Drawer open={open} onOpenChange={setOpen} dirty={bomChanged} title={cur ? cur.nom : t('prd.new')} width="max-w-2xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending || (newPrice && openDocs.isFetching)} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <div className="space-y-8">
            {cur?.a_completer && <p role="status" className="rounded-md bg-accent-bg px-3 py-2 text-sm text-accent">{t('prd.toCompleteHint')}</p>}
            <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
              {manual && !cur && <Field label={t('prd.codeManual')} htmlFor="p-code"><input id="p-code" value={f.code} onChange={(e) => set('code', e.target.value)} className={inputCls} /></Field>}
              <Field label={t('prd.name')} htmlFor="p-nom" className={manual && !cur ? '' : 'sm:col-span-2'}><input id="p-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} autoFocus />{nameErr && <p className="mt-1 text-sm text-danger">{nameErr}</p>}</Field>
              <Field label={t('prd.family')} htmlFor="p-fam"><SmartSelect id="p-fam" options={families} value={f.famille || null} clearable onChange={(v) => set('famille', v === null ? '' : String(v))} onCreate={(x) => set('famille', x)} /></Field>
              <Field label={t('prd.unit')} htmlFor="p-unit"><SmartSelect id="p-unit" options={units} value={f.unite || null} onChange={(v) => set('unite', v === null ? '' : String(v))} onCreate={(x) => set('unite', x)} /></Field>
              <Field label={t('prd.price')} htmlFor="p-prix"><input id="p-prix" inputMode="decimal" value={f.prix} onChange={(e) => set('prix', e.target.value)} className={`${inputCls} num`} /></Field>
              <Field label={t('prd.stockItem')} htmlFor="p-mat"><SmartSelect id="p-mat" options={matOptions} value={f.materiau} clearable disabled={f.service} loading={matsLoading} onChange={(v) => set('materiau', v === null ? null : Number(v))} />{cur && !f.service && f.materiau === (cur.materiau_id ?? null) && <div className="mt-1"><ProductStock produitId={cur.id} nom={cur.nom} onStocked={(m) => { set('materiau', m); setCur((c) => c && { ...c, materiau_id: m }) }} /></div>}</Field>
              <Field label={t('prd.vat')} htmlFor="p-tva"><input id="p-tva" inputMode="decimal" value={f.tva} onChange={(e) => set('tva', e.target.value)} className={`${inputCls} num`} placeholder={t('prd.vatHint')} /></Field>
              <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={f.fodec} onChange={(e) => set('fodec', e.target.checked)} />{t('prd.fodec')}</label>
              <label className="flex items-center gap-2 self-end pb-2 sm:col-span-2"><input type="checkbox" checked={f.service} onChange={(e) => setF((s) => ({ ...s, service: e.target.checked, ...(e.target.checked ? { materiau: null, fodec: false } : {}) }))} /><span>{t('prd.service')}<span className="block text-xs text-muted">{t('prd.serviceHint')}</span></span></label>
              {priceChanged && <Field label={t('prd.priceReason')} htmlFor="p-reason" className="sm:col-span-2"><input id="p-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>}
              {docs.length > 0 && (
                <fieldset className="rounded-md border border-line p-3 sm:col-span-2">
                  <legend className="px-1 font-medium">{t('prd.applyTitle')}</legend>
                  <p className="mb-2 text-sm text-muted">{t('prd.applyHint')}</p>
                  <div className="max-h-56 space-y-1 overflow-y-auto">
                    {docs.map((d) => (
                      <label key={docKey(d)} className="flex items-center gap-2">
                        <input type="checkbox" checked={ticks[docKey(d)] ?? d.au_catalogue} onChange={(e) => { const on = e.target.checked; setTicks((s) => ({ ...s, [docKey(d)]: on })) }} />
                        <span className="min-w-0 flex-1 truncate"><span className="num">{d.numero}</span> · {d.client ?? '—'}</span>
                        <span className="num text-sm text-muted">{Number(d.quantite)} × {fmt(d.prix_unitaire_ht)}{!d.au_catalogue && ` · ${t('prd.applyAgreed')}`}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <Field label={t('prd.description')} htmlFor="p-desc" className="sm:col-span-2"><textarea id="p-desc" rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} className={inputCls} /></Field>
              {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            </form>
            <Bom key={cur?.id ?? 'new'} rows={rows} setRows={setRows} mats={matOptions} loading={matsLoading} />
            {cur && <History id={cur.id} />}
            {cur && <Remove prod={cur} onDone={() => { refresh(); setOpen(false) }} />}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function Bom({ rows, setRows, mats, loading }: { rows: BomRow[]; setRows: Dispatch<SetStateAction<BomRow[]>>; mats: { value: number; label: string }[]; loading: boolean }) {
  const { t } = useT()
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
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
  return (
    <section className="border-t border-line pt-5">
      <h3 className="mb-3 font-semibold">{t('prd.bom')}</h3>
      <LineGrid<BomRow> rows={rows} minWidth="min-w-[420px]" addLabel={t('prd.bomAdd')} removeLabel={t('prd.bomRemove')}
        columns={[
          { id: 'materiau_id', header: t('prd.bomMaterial'), kind: 'select', options: mats, loading, ariaLabel: t('prd.bomMaterial'), onCreate: createArticle, value: (r) => r.materiau_id },
          { id: 'qty', header: t('prd.bomQty'), kind: 'number', width: 'w-40', align: 'right', ariaLabel: t('prd.bomQty'), value: (r) => r.qty },
        ]}
        onAdd={() => setRows((s) => [...s, { materiau_id: null, qty: '' }])} onRemove={(i) => setRows((s) => s.filter((_, j) => j !== i))}
        onCell={(i, c, v) => setRows((s) => s.map((r, j) => (j !== i ? r : c === 'materiau_id' ? { ...r, materiau_id: v == null || v === '' ? null : Number(v) } : { ...r, qty: String(v ?? '') })))} />
      <Flash text={msg} className="mt-3" />
      {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      {ask && <NewArticleDialog key={`${ask.row}:${ask.nom}`} nom={ask.nom} onClose={() => setAsk(null)} onCreated={created} />}
    </section>
  )
}

function History({ id }: { id: number }) {
  const { t, i18n } = useT()
  const { data, isLoading, isError } = useQuery({ queryKey: ['produits', id, 'history'], queryFn: () => api<Hist[]>(`/api/produits/${id}/prix-historique`), retry: false })
  const fmt = (v: number) => money(Number(v), 'TND', i18n.language)
  return (
    <section className="border-t border-line pt-5">
      <h3 className="mb-3 font-semibold">{t('prd.history')}</h3>
      {isLoading ? <p className="text-muted">{t('common.loading')}</p> : isError ? <p className="text-muted">{t('prd.historyError')}</p> : !data || data.length === 0 ? <p className="text-muted">{t('prd.historyNone')}</p> : (
        <ul>{data.map((h) => <li key={h.id} className="flex justify-between gap-4 border-t border-line py-1.5"><span className="num">{fmtDate(h.date_changement)}</span><span>{h.reason_change}</span><span className="num text-muted">{fmt(h.price_ancien)} → {fmt(h.price_nouveau)}</span></li>)}</ul>
      )}
    </section>
  )
}

function Remove({ prod, onDone }: { prod: Prod; onDone: () => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [linked, setLinked] = useState(false)
  const del = useMutation({ mutationFn: (force: boolean) => api(`/api/produits/${prod.id}${force ? '?force=true' : ''}`, { method: 'DELETE', body: reason.trim() ? { reason: reason.trim() } : undefined }) })
  async function run(force: boolean) {
    setErr('')
    try { await del.mutateAsync(force); onDone() } catch (x) { setErr((x as Error).message); setLinked(x instanceof ApiError && x.status === 409 && x.code !== 'PRODUIT_UTILISE') }
  }
  return (
    <section className="border-t border-line pt-5">
      <button type="button" onClick={() => { setErr(''); setStep(true) }} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('prd.delete')}</button>
      <ConfirmDialog open={step} title={t('prd.delete')} message={t('prd.deleteConfirm')} confirmLabel={linked ? t('prd.deleteForce') : t('prd.deleteConfirmBtn')} confirmDisabled={del.isPending} onCancel={() => setStep(false)} onConfirm={() => void run(linked)}>
        <Field label={t('prd.deleteReason')} htmlFor="p-del"><input id="p-del" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
        {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      </ConfirmDialog>
    </section>
  )
}
