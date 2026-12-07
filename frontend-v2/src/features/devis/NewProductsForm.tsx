import { useMemo } from 'react'
import { useT } from '../../i18n'
import { inputCls } from '../../components/Field'
import { SmartSelect, type Option } from '../../components/smart-select'
import { useMateriaux } from '../../lib/queries'
import type { NewProductDraft } from './newProducts'

export function NewProductsForm({ drafts, onChange }: { drafts: NewProductDraft[]; onChange: (d: NewProductDraft[]) => void }) {
  const { t } = useT()
  const mats = useMateriaux()
  const matOptions = useMemo<Option[]>(() => (mats.data ?? []).map((m) => ({ value: m.id, label: m.nom, hint: m.code ?? undefined, keywords: [m.code ?? ''] })), [mats.data])
  const set = (i: number, patch: Partial<NewProductDraft>) => onChange(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)))
  return (
    <div className="space-y-3" data-testid="new-products">
      <p className="text-sm">{t('quotes.np.intro')}</p>
      {drafts.map((d, i) => (
        <fieldset key={d.ligne_id} className="rounded-md border border-line p-3">
          <legend className="px-1 text-sm font-medium">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={d.create} onChange={(e) => set(i, { create: e.target.checked })} />
              {t('quotes.np.addToCatalogue', { nom: d.nom || '—' })}
            </label>
          </legend>
          {d.create ? (
            <div className="grid gap-3 sm:grid-cols-5">
              <label className="text-sm sm:col-span-2">{t('quotes.np.name')}<input value={d.nom} onChange={(e) => set(i, { nom: e.target.value })} className={inputCls} /></label>
              <label className="text-sm">{t('quotes.np.unit')}<input value={d.unite} placeholder="pcs, kg, m²…" onChange={(e) => set(i, { unite: e.target.value })} className={inputCls} /></label>
              <label className="text-sm">{t('quotes.np.price')}<input inputMode="decimal" value={d.prix_vente_ht} onChange={(e) => set(i, { prix_vente_ht: e.target.value })} className={`${inputCls} num`} /></label>
              <label className="text-sm">{t('quotes.np.family')}<input value={d.famille} onChange={(e) => set(i, { famille: e.target.value })} className={inputCls} /></label>
              <div className="text-sm sm:col-span-5">
                <span>{t('quotes.np.stockItem')}</span>
                <SmartSelect ariaLabel={t('quotes.np.stockItem')} options={matOptions} loading={mats.isLoading} clearable value={d.materiau_id} onChange={(v) => set(i, { materiau_id: v == null ? null : Number(v) })} />
                <p className="mt-1 text-xs text-muted">{t('quotes.np.stockHint')}</p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">{t('quotes.np.keepText')}</p>
          )}
        </fieldset>
      ))}
    </div>
  )
}
