import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { SmartSelect } from '../../components/smart-select'
import { AutoInput, Field, inputCls } from '../../components/Field'
import { reduceAuto, type AutoRule, type AutoState } from '../../lib/autofill'
import { money } from '../../lib/format'
import { useT } from '../../i18n'
import {
  CLIENTS, DEPOSIT_BY_TERMS, PRODUCTS, clientOptions, currencyOptions, productOptions, termsOptions, tvaOptions, unitOptions,
} from './data'

type Head = { client?: number; address?: string; terms?: string; currency?: string; tva?: number; deposit?: number; validUntil?: string }
type Line = { product?: number; qty?: number; unit?: string; price?: number; tva?: number }

const headRules: AutoRule<Head>[] = [
  {
    source: 'client',
    clears: ['address', 'terms', 'currency', 'tva'],
    fills: (id) => {
      const c = CLIENTS.find((x) => x.id === id)
      return c ? { address: c.address, terms: c.terms, currency: c.currency, tva: c.tva } : {}
    },
  },
  { source: 'terms', clears: ['deposit'], fills: (t) => ({ deposit: DEPOSIT_BY_TERMS[t as string] ?? 0 }) },
]
const lineRules: AutoRule<Line>[] = [
  {
    source: 'product',
    clears: ['unit', 'price', 'tva'],
    fills: (id) => {
      const p = PRODUCTS.find((x) => x.id === id)
      return p ? { unit: p.unit, price: p.price, tva: p.tva } : {}
    },
  },
]

const empty = <T extends object>(values: T): AutoState<T> => ({ values, touched: new Set(), auto: new Set() })
const plusDays = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10)

export function DevisForm() {
  const { t, i18n } = useT()
  const [head, setHead] = useState(() => empty<Head>({ currency: 'TND', deposit: 0, validUntil: plusDays(30) }))
  const [lines, setLines] = useState<AutoState<Line>[]>(() => [empty<Line>({ qty: 1 })])
  const h = head.values
  const cur = h.currency ?? 'TND'
  const setH = <K extends keyof Head>(k: K, v: Head[K]) => setHead((s) => reduceAuto(s, k, v, true, headRules, null))
  const setL = <K extends keyof Line>(i: number, k: K, v: Line[K]) =>
    setLines((ls) => ls.map((s, j) => (j === i ? reduceAuto(s, k, v, true, lineRules, null) : s)))

  const totals = lines.reduce(
    (a, { values: l }) => {
      const ht = (l.qty ?? 0) * (l.price ?? 0)
      return { ht: a.ht + ht, tva: a.tva + (ht * (l.tva ?? 0)) / 100 }
    },
    { ht: 0, tva: 0 },
  )
  const fmt = (n: number) => money(n, cur, i18n.language)
  const num = (v: string) => (v === '' ? undefined : Number(v))

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">{t('devis.title')}</h1>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <section className="rounded-xl border border-line bg-surface p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('devis.client')} htmlFor="f-client" className="sm:col-span-2">
                <SmartSelect id="f-client" options={clientOptions} value={h.client ?? null} onChange={(v) => setH('client', v as number | undefined)} placeholder={t('devis.clientPlaceholder')} clearable />
              </Field>
              <Field label={t('devis.address')} htmlFor="f-address" className="sm:col-span-2">
                <AutoInput id="f-address" value={h.address ?? ''} auto={head.auto.has('address')} onChange={(e) => setH('address', e.target.value)} />
              </Field>
              <Field label={t('devis.terms')} htmlFor="f-terms">
                <SmartSelect id="f-terms" options={termsOptions} value={h.terms ?? null} onChange={(v) => setH('terms', v as string | undefined)} auto={head.auto.has('terms')} clearable />
              </Field>
              <Field label={t('devis.currency')} htmlFor="f-currency">
                <SmartSelect id="f-currency" options={currencyOptions} value={h.currency ?? null} onChange={(v) => setH('currency', v as string | undefined)} auto={head.auto.has('currency')} />
              </Field>
              <Field label={t('devis.tva')} htmlFor="f-tva">
                <SmartSelect id="f-tva" options={tvaOptions} value={h.tva ?? null} onChange={(v) => setH('tva', v as number | undefined)} auto={head.auto.has('tva')} />
              </Field>
              <Field label={t('devis.deposit')} htmlFor="f-deposit">
                <AutoInput id="f-deposit" type="number" min={0} max={100} value={h.deposit ?? ''} auto={head.auto.has('deposit')} onChange={(e) => setH('deposit', num(e.target.value))} className="num" />
              </Field>
              <Field label={t('devis.validUntil')} htmlFor="f-valid">
                <input id="f-valid" type="date" value={h.validUntil ?? ''} onChange={(e) => setH('validUntil', e.target.value)} className={inputCls} />
              </Field>
            </div>
          </section>

          <section className="rounded-xl border border-line bg-surface p-5">
            <h2 className="mb-3 text-base font-semibold">{t('devis.lines')}</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-separate border-spacing-y-2 text-left">
                <thead>
                  <tr className="text-sm text-muted">
                    <th className="w-[34%] font-medium">{t('devis.product')}</th>
                    <th className="font-medium">{t('devis.qty')}</th>
                    <th className="font-medium">{t('devis.unit')}</th>
                    <th className="font-medium">{t('devis.price')}</th>
                    <th className="font-medium">{t('devis.vat')}</th>
                    <th className="text-right font-medium">{t('devis.lineTotal')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lines.map(({ values: l, auto }, i) => (
                    <tr key={i} className="align-top">
                      <td className="pr-2"><SmartSelect ariaLabel={t('devis.product')} storageKey="line-product" options={productOptions} value={l.product ?? null} onChange={(v) => setL(i, 'product', v as number | undefined)} placeholder={t('devis.productPlaceholder')} /></td>
                      <td className="w-24 pr-2"><input aria-label={t('devis.qty')} type="number" min={0} step="any" value={l.qty ?? ''} onChange={(e) => setL(i, 'qty', num(e.target.value))} className={`${inputCls} num`} /></td>
                      <td className="w-32 pr-2"><SmartSelect ariaLabel={t('devis.unit')} storageKey="line-unit" options={unitOptions} value={l.unit ?? null} onChange={(v) => setL(i, 'unit', v as string | undefined)} auto={auto.has('unit')} /></td>
                      <td className="w-36 pr-2"><AutoInput aria-label={t('devis.price')} type="number" min={0} step="any" value={l.price ?? ''} auto={auto.has('price')} onChange={(e) => setL(i, 'price', num(e.target.value))} className="num" /></td>
                      <td className="w-28 pr-2"><SmartSelect ariaLabel={t('devis.vat')} storageKey="line-vat" options={tvaOptions} value={l.tva ?? null} onChange={(v) => setL(i, 'tva', v as number | undefined)} auto={auto.has('tva')} /></td>
                      <td className="num pt-2 text-right font-medium">{fmt((l.qty ?? 0) * (l.price ?? 0))}</td>
                      <td className="pl-2 pt-1">
                        <button type="button" aria-label={t('devis.removeLine')} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))} className="rounded p-2 text-muted hover:bg-danger-bg hover:text-danger"><Trash2 size={16} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" onClick={() => setLines((ls) => [...ls, empty<Line>({ qty: 1 })])} className="mt-2 inline-flex items-center gap-2 rounded-md border border-dashed border-line px-3 py-2 text-accent hover:border-accent">
              <Plus size={16} aria-hidden /> {t('devis.addLine')}
            </button>
          </section>
        </div>

        <aside className="h-fit space-y-4 rounded-xl border border-line bg-surface p-5 lg:sticky lg:top-0">
          <h2 className="text-base font-semibold">{t('devis.summary')}</h2>
          <dl className="space-y-2">
            <div className="flex justify-between"><dt className="text-muted">{t('devis.totalHt')}</dt><dd data-testid="total-ht" className="num">{fmt(totals.ht)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">{t('devis.totalTva')}</dt><dd className="num">{fmt(totals.tva)}</dd></div>
            <div className="flex justify-between border-t border-line pt-2 text-lg font-semibold"><dt>{t('devis.totalTtc')}</dt><dd data-testid="total-ttc" className="num">{fmt(totals.ht + totals.tva)}</dd></div>
          </dl>
          <p className="text-sm text-muted">{t('devis.autoNote')}</p>
        </aside>
      </div>

      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 mt-6 flex justify-end gap-3 border-t border-line bg-surface px-6 py-3">
        <button type="button" className="rounded-md border border-line px-4 py-2 font-medium text-fg hover:bg-surface-3">{t('devis.saveDraft')}</button>
        <button type="button" className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('devis.saveSend')}</button>
      </div>
    </div>
  )
}
