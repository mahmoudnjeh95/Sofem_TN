import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { SmartSelect } from '../../components/smart-select'
import { parseNumber } from '../../components/line-grid/gridLogic'
import { api } from '../../lib/api'
import { money } from '../../lib/format'
import { useMateriaux } from '../../lib/queries'

type Val = { id: number; value: string; label: string; price_delta: number; materiau_id: number | null; materiau_qty: number }
type Char = { id: number; code: string; label: string; required: boolean; values: Val[] }
type Prod = { id: number; code: string; nom: string; characteristics: Char[] }
type Conf = { variant_key: string; price_delta: number; bom_extra: { materiau_id: number; quantity: number }[]; pricing?: { unit_price: number } }
type Confirm = { kind: 'char' | 'value'; id: number } | null
const card = 'rounded-xl border border-line bg-surface p-4'
const btn = 'rounded-md border border-line px-4 py-2 font-medium hover:border-accent'

export function VariantsPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const { data, error, refetch, isLoading } = useQuery({ queryKey: ['variants'], queryFn: () => api<Prod[]>('/api/variants/all') })
  const { data: mats = [], isLoading: matsLoading } = useMateriaux()
  const [pid, setPid] = useState<number | null>(null)
  const prod = data?.find((p) => p.id === pid) ?? null
  const prodOptions = useMemo(() => (data ?? []).map((p) => ({ value: p.id, label: p.nom, hint: p.code, keywords: [p.code] })), [data])
  const matOptions = useMemo(() => mats.map((m) => ({ value: m.id, label: m.code ? `${m.code} · ${m.nom}` : m.nom })), [mats])
  const refresh = () => qc.invalidateQueries({ queryKey: ['variants'] })

  const [ch, setCh] = useState({ code: '', label: '', required: true })
  const [chErr, setChErr] = useState('')
  const addChar = useMutation({ mutationFn: () => api('/api/variants/characteristics', { method: 'POST', body: { produit_id: pid, code: ch.code.trim().toUpperCase(), label: ch.label.trim() || ch.code.trim(), required: ch.required } }), onSuccess: refresh })
  async function submitChar() {
    setChErr('')
    if (!ch.code.trim()) return setChErr(t('var.charNeedCode'))
    try { await addChar.mutateAsync(); setCh({ code: '', label: '', required: true }) } catch (x) { setChErr((x as Error).message) }
  }
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [delErr, setDelErr] = useState('')
  const del = useMutation({ mutationFn: (c: NonNullable<Confirm>) => api(`/api/variants/${c.kind === 'char' ? 'characteristics' : 'values'}/${c.id}`, { method: 'DELETE' }), onSuccess: refresh })
  async function runDelete() {
    if (!confirm) return
    setDelErr('')
    try { await del.mutateAsync(confirm); setConfirm(null) } catch (x) { setDelErr((x as Error).message) }
  }
  const askDelete = (c: NonNullable<Confirm>) => { setDelErr(''); setConfirm(c) }

  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.i.variants')} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <>
          <div className="max-w-md"><Field label={t('var.product')} htmlFor="var-product"><SmartSelect id="var-product" options={prodOptions} value={pid} loading={isLoading} onChange={(v) => { setPid(v === null ? null : Number(v)); setConfirm(null) }} /></Field></div>
          {!prod ? <Overview prods={data ?? []} loading={isLoading} onPick={(id) => { setPid(id); setConfirm(null) }} /> : (
            <div className="space-y-6">
              {prod.characteristics.length === 0 && <p className="text-muted">{t('var.none')}</p>}
              {prod.characteristics.map((c) => (
                <section key={c.id} aria-label={c.label} className={card}>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h2 className="font-semibold">{c.label} <span className="ml-2 text-sm font-normal text-muted">{c.code}{c.required ? ` · ${t('var.required')}` : ''}</span></h2>
                    <button type="button" aria-label={t('var.deleteChar')} title={t('var.deleteChar')} onClick={() => askDelete({ kind: 'char', id: c.id })} className="rounded-md p-2 text-muted hover:bg-surface-3 hover:text-danger"><Trash2 size={16} /></button>
                  </div>
                  {confirm?.kind === 'char' && confirm.id === c.id && <ConfirmBar err={delErr} pending={del.isPending} onOk={runDelete} onCancel={() => setConfirm(null)} />}
                  <table className="mb-3 w-full"><thead><tr className="text-left text-sm text-muted"><th className="py-1 font-medium">{t('var.valueCode')}</th><th className="py-1 font-medium">{t('var.valueLabel')}</th><th className="py-1 text-right font-medium">{t('var.priceDelta')}</th><th className="py-1 font-medium">{t('var.material')}</th><th /></tr></thead>
                    <tbody>{c.values.map((v) => (
                      <tr key={v.id} className="border-t border-line">
                        <td className="py-1.5 num">{v.value}</td><td className="py-1.5">{v.label}</td>
                        <td className="num py-1.5 text-right">{money(Number(v.price_delta), 'TND')}</td>
                        <td className="py-1.5 text-muted">{v.materiau_id ? `${mats.find((m) => m.id === v.materiau_id)?.nom ?? v.materiau_id} × ${v.materiau_qty}` : ''}</td>
                        <td className="py-1.5 text-right"><button type="button" aria-label={t('var.deleteValue')} title={t('var.deleteValue')} onClick={() => askDelete({ kind: 'value', id: v.id })} className="rounded-md p-1.5 text-muted hover:bg-surface-3 hover:text-danger"><Trash2 size={14} /></button></td>
                      </tr>))}
                    </tbody></table>
                  {confirm?.kind === 'value' && c.values.some((v) => v.id === confirm.id) && <ConfirmBar err={delErr} pending={del.isPending} onOk={runDelete} onCancel={() => setConfirm(null)} />}
                  <ValueForm char={c} matOptions={matOptions} matsLoading={matsLoading} onAdded={refresh} />
                </section>
              ))}
              <section className={card}>
                <h2 className="mb-3 font-semibold">{t('var.addChar')}</h2>
                <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto_auto]">
                  <Field label={t('var.charCode')} htmlFor="ch-code"><input id="ch-code" value={ch.code} onChange={(e) => setCh({ ...ch, code: e.target.value })} className={inputCls} /></Field>
                  <Field label={t('var.charLabel')} htmlFor="ch-label"><input id="ch-label" value={ch.label} onChange={(e) => setCh({ ...ch, label: e.target.value })} className={inputCls} /></Field>
                  <label className="flex items-center gap-2 pb-2"><input type="checkbox" checked={ch.required} onChange={(e) => setCh({ ...ch, required: e.target.checked })} />{t('var.required')}</label>
                  <button type="button" onClick={submitChar} disabled={addChar.isPending} className={btn}>{t('var.charSave')}</button>
                </div>
                {chErr && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{chErr}</p>}
              </section>
              {prod.characteristics.length > 0 && <Tester prod={prod} mats={mats} />}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** Every product that has options, with each characteristic and its values; a row opens that product. */
function Overview({ prods, loading, onPick }: { prods: Prod[]; loading: boolean; onPick: (id: number) => void }) {
  const { t } = useT()
  const configured = prods.filter((p) => p.characteristics.length > 0)
  if (loading) return <p className="text-muted">{t('common.loading')}</p>
  if (configured.length === 0) return <p className="text-muted">{t('var.noneAny')}</p>
  return (
    <section aria-label={t('var.overview')} className="space-y-3">
      <div>
        <h2 className="text-base font-semibold">{t('var.overview')} <span className="ml-1 text-sm font-normal text-muted num">({configured.length})</span></h2>
        <p className="text-sm text-muted">{t('var.overviewHint')}</p>
      </div>
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[640px]">
          <thead><tr className="border-b border-line text-left text-sm text-muted"><th className="px-4 py-2 font-medium">{t('var.colProduct')}</th><th className="px-4 py-2 font-medium">{t('var.colOptions')}</th><th /></tr></thead>
          <tbody>
            {configured.map((p) => (
              <tr key={p.id} onClick={() => onPick(p.id)} className="cursor-pointer border-t border-line align-top hover:bg-surface-2">
                <td className="px-4 py-3"><div className="font-medium">{p.nom}</div><div className="num text-sm text-muted">{p.code}</div></td>
                <td className="px-4 py-3">
                  <ul className="space-y-1.5">
                    {p.characteristics.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">{c.label}</span>
                        <span className="text-sm text-muted">{c.code}{c.required ? ` · ${t('var.required')}` : ''}</span>
                        {c.values.length === 0
                          ? <span className={`rounded px-2 py-0.5 text-sm ${c.required ? 'bg-warning-bg text-warning' : 'text-muted'}`}>{c.required ? t('var.noValues') : '—'}</span>
                          : c.values.map((v) => <span key={v.id} className="rounded border border-line bg-surface-2 px-2 py-0.5 text-sm">{v.label}</span>)}
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="px-4 py-3 text-right"><button type="button" aria-label={t('var.manageOf', { nom: p.nom })} onClick={(e) => { e.stopPropagation(); onPick(p.id) }} className="rounded-md border border-line px-3 py-1.5 text-sm font-medium hover:border-accent">{t('var.manage')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function ConfirmBar({ err, pending, onOk, onCancel }: { err: string; pending: boolean; onOk: () => void; onCancel: () => void }) {
  const { t } = useT()
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md bg-danger-bg px-3 py-2">
      {err && <p role="alert" className="text-danger">{err}</p>}
      <button type="button" onClick={onOk} disabled={pending} className="rounded-md bg-danger px-3 py-1.5 font-semibold text-on-accent disabled:opacity-60">{t('var.confirm')}</button>
      <button type="button" onClick={onCancel} className="rounded-md border border-line px-3 py-1.5">{t('var.cancel')}</button>
    </div>
  )
}

function ValueForm({ char, matOptions, matsLoading, onAdded }: { char: Char; matOptions: { value: number; label: string }[]; matsLoading: boolean; onAdded: () => void }) {
  const { t } = useT()
  const empty = { value: '', label: '', delta: '', mat: null as number | null, qty: '' }
  const [v, setV] = useState(empty)
  const [err, setErr] = useState('')
  const add = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { characteristic_id: char.id, value: v.value.trim().toUpperCase(), label: v.label.trim() || v.value.trim(), price_delta: parseNumber(v.delta) ?? 0 }
      if (v.mat !== null) { body.materiau_id = v.mat; body.materiau_qty = parseNumber(v.qty) ?? 0 }
      return api('/api/variants/values', { method: 'POST', body })
    },
    onSuccess: onAdded,
  })
  async function submit() {
    setErr('')
    if (!v.value.trim()) return setErr(t('var.valueNeed'))
    try { await add.mutateAsync(); setV(empty) } catch (x) { setErr((x as Error).message) }
  }
  const id = (k: string) => `v-${char.id}-${k}`
  return (
    <div className="border-t border-line pt-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('var.valueCode')} htmlFor={id('v')}><input id={id('v')} value={v.value} onChange={(e) => setV({ ...v, value: e.target.value })} className={inputCls} /></Field>
        <Field label={t('var.valueLabel')} htmlFor={id('l')}><input id={id('l')} value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} className={inputCls} /></Field>
        <Field label={t('var.priceDelta')} htmlFor={id('d')}><input id={id('d')} inputMode="decimal" value={v.delta} onChange={(e) => setV({ ...v, delta: e.target.value })} className={`${inputCls} num`} /></Field>
        <Field label={t('var.material')} htmlFor={id('m')}><SmartSelect id={id('m')} options={matOptions} value={v.mat} clearable loading={matsLoading} onChange={(x) => setV({ ...v, mat: x === null ? null : Number(x) })} /></Field>
        {v.mat !== null && <Field label={t('var.materialQty')} htmlFor={id('q')}><input id={id('q')} inputMode="decimal" value={v.qty} onChange={(e) => setV({ ...v, qty: e.target.value })} className={`${inputCls} num`} /></Field>}
      </div>
      {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      <button type="button" onClick={submit} disabled={add.isPending} className={`${btn} mt-3`}>{t('var.valueAdd')}</button>
    </div>
  )
}

function Tester({ prod, mats }: { prod: Prod; mats: { id: number; nom: string }[] }) {
  const { t, i18n } = useT()
  const [sel, setSel] = useState<Record<string, string>>({})
  const [base, setBase] = useState('')
  const [res, setRes] = useState<Conf | null>(null)
  const [err, setErr] = useState('')
  async function run() {
    setErr(''); setRes(null)
    const body: Record<string, unknown> = { produit_id: prod.id, selections: sel }
    const b = parseNumber(base); if (b !== undefined) body.base_price = b
    try { setRes(await api<Conf>('/api/variants/configure', { method: 'POST', body })) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <section aria-label={t('var.tester')} className={card}>
      <h2 className="mb-3 font-semibold">{t('var.tester')}</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {prod.characteristics.map((c) => (
          <Field key={c.id} label={c.label} htmlFor={`t-${c.id}`}>
            <SmartSelect id={`t-${c.id}`} options={c.values.map((v) => ({ value: v.value, label: v.label }))} value={sel[c.code] ?? null} clearable placeholder={t('var.choose')} onChange={(x) => setSel((s) => { const n = { ...s }; if (x === null) delete n[c.code]; else n[c.code] = String(x); return n })} />
          </Field>
        ))}
        <Field label={t('var.testBase')} htmlFor="t-base"><input id="t-base" inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} className={`${inputCls} num`} /></Field>
      </div>
      <button type="button" onClick={run} className={`${btn} mt-3`}>{t('var.testRun')}</button>
      {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      {res && (
        <dl className="mt-4 grid gap-1">
          <div className="flex gap-3"><dt className="text-muted">{t('var.testKey')}</dt><dd className="num font-medium">{res.variant_key}</dd></div>
          <div className="flex gap-3"><dt className="text-muted">{t('var.testDelta')}</dt><dd className="num">{money(Number(res.price_delta), 'TND', i18n.language)}</dd></div>
          {res.bom_extra.length > 0 && <div className="flex gap-3"><dt className="text-muted">{t('var.testExtra')}</dt><dd>{res.bom_extra.map((b) => `${mats.find((m) => m.id === b.materiau_id)?.nom ?? b.materiau_id} × ${b.quantity}`).join(', ')}</dd></div>}
          {res.pricing && <div className="flex gap-3"><dt className="text-muted">{t('var.testPrice')}</dt><dd className="num font-medium">{money(Number(res.pricing.unit_price), 'TND', i18n.language)}</dd></div>}
        </dl>
      )}
    </section>
  )
}
