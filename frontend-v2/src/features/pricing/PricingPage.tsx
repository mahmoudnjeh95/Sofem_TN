import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Drawer } from '../../components/Drawer'
import { Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect, type Option } from '../../components/smart-select'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { money } from '../../lib/format'
import { useClients, useProduits } from '../../lib/queries'
import { CONDITION_TYPES, useConditions, useCreateCondition, useDeleteCondition, useQuote, type Condition, type QuoteResult } from './pricingApi'
import { DateInput } from '../../components/DateInput'

const FORM_ID = 'pricing-form'
const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'

export function PricingPage() {
  const { t, i18n } = useT()
  const { data, isLoading, error, refetch } = useConditions()
  const { data: clients = [] } = useClients()
  const { data: produits = [] } = useProduits()
  const create = useCreateCondition()
  const del = useDeleteCondition()
  const quote = useQuote()
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState<Condition | null>(null)
  const [asking, setAsking] = useState(false)
  const [errMsg, setErrMsg] = useState('')
  const [fieldErr, setFieldErr] = useState('')
  const [f, setF] = useState({ type: null as string | null, client: null as number | null, produit: null as number | null, minQty: '', valueType: 'PERCENT', value: '', from: '', to: '', notes: '' })
  const [sim, setSim] = useState({ produit: null as number | null, client: null as number | null, qty: '1', base: '', baseTouched: false })
  const [simResult, setSimResult] = useState<QuoteResult | null>(null)
  const [simErr, setSimErr] = useState('')
  const typeLabel = (v: string | number) => (i18n.exists(`pricing.type.${v}`) ? t(`pricing.type.${v}`) : String(v))
  const fmt = (n: number) => money(n, 'TND', i18n.language)

  const clientOptions = useMemo<Option[]>(() => clients.map((c) => ({ value: c.id, label: c.nom, hint: c.ville ?? undefined })), [clients])
  const produitOptions = useMemo<Option[]>(() => produits.map((p) => ({ value: p.id, label: p.nom, hint: p.code ?? undefined, group: p.famille ?? undefined, keywords: [p.code ?? ''] })), [produits])
  const typeOptions = CONDITION_TYPES.map((x) => ({ value: x, label: typeLabel(x) }))
  const valueTypeOptions = ['PERCENT', 'AMOUNT'].map((x) => ({ value: x, label: t(`pricing.valueType.${x}`) }))
  const produitName = (id?: number | null) => produits.find((p) => p.id === id)?.nom

  const columns: Col<Condition>[] = [
    { id: 'type', header: t('pricing.type'), accessor: (c) => typeLabel(c.condition_type) },
    { id: 'client', header: t('pricing.customer'), accessor: (c) => c.client_nom ?? t('pricing.allCustomers') },
    { id: 'target', header: t('pricing.target'), accessor: (c) => (c.produit_id ? (produitName(c.produit_id) ?? `#${c.produit_id}`) : c.materiau_id ? `#${c.materiau_id}` : t('pricing.allProducts')) },
    { id: 'min', header: t('pricing.minQty'), numeric: true, accessor: (c) => (c.min_qty == null ? null : Number(c.min_qty)) },
    { id: 'value', header: t('pricing.value'), numeric: true, accessor: (c) => Number(c.value), cell: (c) => (c.value_type === 'PERCENT' ? `${c.value} %` : `${c.value} TND`) },
    { id: 'from', header: t('pricing.validFrom'), accessor: (c) => c.valid_from },
    { id: 'to', header: t('pricing.validTo'), accessor: (c) => c.valid_to },
    { id: 'notes', header: t('pricing.notes'), accessor: (c) => c.notes, hidden: true },
  ]

  const openNew = () => { setCurrent(null); setErrMsg(''); setFieldErr(''); setAsking(false); setF({ type: null, client: null, produit: null, minQty: '', valueType: 'PERCENT', value: '', from: '', to: '', notes: '' }); setOpen(true) }
  const openRow = (c: Condition) => { setCurrent(c); setErrMsg(''); setAsking(false); setOpen(true) }
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))
  /** A new condition filled from an existing one (next year's price): the old one stays until it is deleted. */
  const copy = (c: Condition) => {
    setF({ type: c.condition_type, client: c.client_id ?? null, produit: c.produit_id ?? null, minQty: c.min_qty == null ? '' : String(Number(c.min_qty)), valueType: c.value_type, value: String(Number(c.value)), from: c.valid_from?.slice(0, 10) ?? '', to: c.valid_to?.slice(0, 10) ?? '', notes: c.notes ?? '' })
    setCurrent(null); setErrMsg(''); setFieldErr(''); setAsking(false)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErrMsg(''); setFieldErr('')
    if (!f.type) return setFieldErr(t('pricing.typeRequired'))
    const value = parseNumber(f.value)
    if (value === undefined) return setFieldErr(t('pricing.valueRequired'))
    if (f.from && f.to && f.to < f.from) return setFieldErr(t('pricing.dateOrder'))
    try {
      await create.mutateAsync({
        condition_type: f.type, client_id: f.client, produit_id: f.produit, min_qty: parseNumber(f.minQty) ?? 0, value_type: f.valueType, value,
        valid_from: f.from || null, valid_to: f.to || null, notes: f.notes.trim() || null,
      })
      setOpen(false)
    } catch (err) { setErrMsg((err as Error).message) }
  }

  async function simulate() {
    setSimErr('')
    try {
      setSimResult(await quote.mutateAsync({ produit_id: sim.produit, client_id: sim.client, quantity: parseNumber(sim.qty) ?? 1, base_price: parseNumber(sim.base) ?? null }))
    } catch (err) { setSimErr((err as Error).message) }
  }

  return (
    <div>
      <PageHeader
        title={t('nav.i.pricing')}
        actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('pricing.new')}</button>}
      />
      {error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : (
        <DataTable id="pricing" rows={data ?? []} columns={columns} getRowId={(c) => c.id} loading={isLoading} onRowClick={openRow}
          facets={[{ id: 'type', label: t('pricing.filterType'), accessor: (c) => c.condition_type, format: typeLabel }]} exportName="tarification" />
      )}

      <section aria-label={t('pricing.simulator')} className="mt-6 rounded-xl border border-line bg-surface p-5">
        <h2 className="mb-3 text-base font-semibold">{t('pricing.simulator')}</h2>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label={t('pricing.simProduct')} htmlFor="s-prod"><SmartSelect id="s-prod" options={produitOptions} value={sim.produit} clearable onChange={(v) => setSim((s) => { const id = v === null ? null : Number(v); const price = produits.find((p) => p.id === id)?.prix_vente_ht; return { ...s, produit: id, ...(!s.baseTouched ? { base: price != null ? String(price) : '' } : {}) } })} /></Field>
          <Field label={t('pricing.simCustomer')} htmlFor="s-cli"><SmartSelect id="s-cli" options={clientOptions} value={sim.client} clearable onChange={(v) => setSim((s) => ({ ...s, client: v === null ? null : Number(v) }))} /></Field>
          <Field label={t('pricing.qty')} htmlFor="s-qty"><input id="s-qty" inputMode="decimal" value={sim.qty} onChange={(e) => setSim((s) => ({ ...s, qty: e.target.value }))} className={`${inputCls} num`} /></Field>
          <Field label={t('pricing.basePrice')} htmlFor="s-base"><input id="s-base" inputMode="decimal" value={sim.base} onChange={(e) => setSim((s) => ({ ...s, base: e.target.value, baseTouched: e.target.value !== '' }))} className={`${inputCls} num`} /></Field>
        </div>
        <button type="button" onClick={simulate} className={`${btn} mt-4`}>{t('pricing.simulate')}</button>
        {simErr && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{simErr}</p>}
        {simResult && (
          <div className="mt-4">
            {simResult.warning && <p role="status" className="mb-3 rounded-md bg-warning-bg px-3 py-2 text-warning">{simResult.warning}</p>}
            <p className="flex gap-6"><span><span className="text-muted">{t('pricing.unitPrice')} </span><strong data-testid="sim-unit" className="num">{fmt(simResult.unit_price)}</strong></span><span><span className="text-muted">{t('pricing.total')} </span><strong data-testid="sim-total" className="num">{fmt(simResult.total)}</strong></span></p>
            <h3 className="mt-3 text-sm font-medium text-muted">{t('pricing.steps')}</h3>
            <ul className="mt-1 divide-y divide-line text-sm">
              {simResult.steps.map((s, i) => (<li key={i} className="flex justify-between py-1.5"><span>{typeLabel(s.type)}{s.value != null && <span className="num text-muted"> {s.value_type === 'PERCENT' ? `${s.value} %` : fmt(s.value)}</span>}</span><span className="num">{fmt(s.unit)}</span></li>))}
            </ul>
          </div>
        )}
      </section>

      <Drawer
        open={open}
        onOpenChange={setOpen}
        title={current ? typeLabel(current.condition_type) : t('pricing.new')}
        footer={current ? undefined : (
          <>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
            <button type="submit" form={FORM_ID} disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{create.isPending ? t('common.saving') : t('common.save')}</button>
          </>
        )}
      >
        {open && current && (
          <div className="space-y-3">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-muted">{t('pricing.customer')}</dt><dd>{current.client_nom ?? t('pricing.allCustomers')}</dd></div>
              <div><dt className="text-muted">{t('pricing.target')}</dt><dd>{current.produit_id ? (produitName(current.produit_id) ?? `#${current.produit_id}`) : t('pricing.allProducts')}</dd></div>
              <div><dt className="text-muted">{t('pricing.minQty')}</dt><dd className="num">{current.min_qty ?? 0}</dd></div>
              <div><dt className="text-muted">{t('pricing.value')}</dt><dd className="num">{current.value_type === 'PERCENT' ? `${current.value} %` : `${current.value} TND`}</dd></div>
              <div><dt className="text-muted">{t('pricing.validFrom')}</dt><dd className="num">{current.valid_from ?? '—'}</dd></div>
              <div><dt className="text-muted">{t('pricing.validTo')}</dt><dd className="num">{current.valid_to ?? '—'}</dd></div>
            </dl>
            {current.notes && <p>{current.notes}</p>}
            {errMsg && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{errMsg}</p>}
            <div className="border-t border-line pt-4">
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => copy(current)} className="rounded-md border border-line px-3 py-2 font-medium hover:border-accent">{t('pricing.copy')}</button>
                <button type="button" onClick={() => setAsking(true)} className="rounded-md border border-line px-3 py-2 text-danger hover:bg-danger-bg">{t('pricing.delete')}</button>
              </div>
              <ConfirmDialog open={asking} title={t('pricing.delete')} message={t('pricing.deleteAsk')} confirmLabel={t('pricing.confirmDelete')} confirmDisabled={del.isPending} onCancel={() => setAsking(false)}
                onConfirm={async () => { try { await del.mutateAsync(current.id); setAsking(false); setOpen(false) } catch (err) { setAsking(false); setErrMsg((err as Error).message) } }} />
            </div>
          </div>
        )}
        {open && !current && (
          <form id={FORM_ID} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
            <Field label={t('pricing.type')} htmlFor="p-type" className="sm:col-span-2"><SmartSelect id="p-type" options={typeOptions} value={f.type} onChange={(v) => set('type', v === null ? null : String(v))} /></Field>
            <Field label={t('pricing.customer')} htmlFor="p-client"><SmartSelect id="p-client" options={clientOptions} value={f.client} placeholder={t('pricing.allCustomers')} clearable onChange={(v) => set('client', v === null ? null : Number(v))} /></Field>
            <Field label={t('pricing.product')} htmlFor="p-prod"><SmartSelect id="p-prod" options={produitOptions} value={f.produit} placeholder={t('pricing.allProducts')} clearable onChange={(v) => set('produit', v === null ? null : Number(v))} /></Field>
            <Field label={t('pricing.minQty')} htmlFor="p-min"><input id="p-min" inputMode="decimal" value={f.minQty} onChange={(e) => set('minQty', e.target.value)} className={`${inputCls} num`} /></Field>
            <Field label={t('pricing.valueType')} htmlFor="p-vtype"><SmartSelect id="p-vtype" options={valueTypeOptions} value={f.valueType} onChange={(v) => set('valueType', v === null ? 'PERCENT' : String(v))} /></Field>
            <Field label={t('pricing.value')} htmlFor="p-value"><input id="p-value" inputMode="decimal" value={f.value} onChange={(e) => set('value', e.target.value)} className={`${inputCls} num`} /></Field>
            <span />
            <Field label={t('pricing.validFrom')} htmlFor="p-from"><DateInput id="p-from" value={f.from} onChange={(e) => set('from', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pricing.validTo')} htmlFor="p-to"><DateInput id="p-to" value={f.to} onChange={(e) => set('to', e.target.value)} className={inputCls} /></Field>
            <Field label={t('pricing.notes')} htmlFor="p-notes" className="sm:col-span-2"><textarea id="p-notes" rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} className={inputCls} /></Field>
            {fieldErr && <p className="text-danger sm:col-span-2">{fieldErr}</p>}
            {errMsg && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{errMsg}</p>}
          </form>
        )}
      </Drawer>
    </div>
  )
}
