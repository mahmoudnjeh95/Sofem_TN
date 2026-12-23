import { useQuery } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { api } from '../../lib/api'
import { fmtDate, money } from '../../lib/format'
import type { Line } from './devisRules'

type Last = { produit_id: number; prix: number | string; quantite: number | string; date: string; numero: string }
const same = (a: number, b: number) => Math.abs(a - b) < 0.0005

/**
 * Under the lines: what this customer last paid for each article and, on a copied quote, the lines whose price is no
 * longer today's. Nothing changes by itself; a button takes the price. Only a help: when it cannot load, it shows nothing.
 */
export function PriceHistory({ clientId, lines, basePrices, copied, onUse }: {
  clientId: number | null; lines: Line[]; basePrices: Map<number, number>; copied: boolean; onUse: (row: number, price: number) => void
}) {
  const { t, i18n } = useT()
  const fmt = (n: number) => money(n, 'TND', i18n.language)
  const rows = lines.flatMap((l, i) => (l.produit_id == null ? [] : [{ i, pid: l.produit_id, qty: Number(l.quantite) || 1, price: Number(l.prix_unitaire_ht) || 0, name: l.designation }]))
  const ids = [...new Set(rows.map((r) => r.pid))].sort((a, b) => a - b).join(',')
  const last = useQuery({
    queryKey: ['last-prices', clientId, ids], enabled: clientId != null && ids !== '', retry: false,
    queryFn: () => api<Last[]>('/api/pricing/last-prices', { params: { client_id: clientId!, produit_ids: ids } }),
  })
  const asked = rows.filter((r) => basePrices.has(r.pid)).map((r) => ({ i: r.i, produit_id: r.pid, quantity: r.qty, base_price: basePrices.get(r.pid)! }))
  const today = useQuery({
    queryKey: ['today-prices', clientId, asked], enabled: copied && asked.length > 0, retry: false,
    queryFn: async () => Object.fromEntries(await Promise.all(asked.map(async ({ i, ...b }) => [i, (await api<{ unit_price: number }>('/api/pricing/quote', { method: 'POST', body: { ...b, client_id: clientId } })).unit_price] as const))) as Record<number, number>,
  })
  const byProduct = new Map((Array.isArray(last.data) ? last.data : []).map((x) => [x.produit_id, x]))
  const shown = rows.map((r) => {
    const now = copied ? Number(today.data?.[r.i]) : NaN
    return { ...r, last: byProduct.get(r.pid), now: Number.isFinite(now) && now > 0 && !same(now, r.price) ? now : null }
  })
  const changed = shown.filter((r) => r.now != null)
  const known = shown.filter((r) => r.last)
  const use = (row: number, price: number, name: string) => (
    <button type="button" onClick={() => onUse(row, price)} aria-label={t('prices.useFor', { price: fmt(price), name })} className="rounded-md border border-line bg-surface px-2 py-0.5 text-accent hover:border-accent">{t('prices.use')}</button>
  )
  return (
    <>
      {changed.length > 0 && (
        <section aria-label={t('prices.changed')} className="mt-3 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{t('prices.changed')}</h3>
            {changed.length > 1 && <button type="button" onClick={() => changed.forEach((r) => onUse(r.i, r.now!))} className="rounded-md border border-warning px-2 py-0.5 font-medium hover:bg-surface">{t('prices.useAll')}</button>}
          </div>
          <ul>{changed.map((r) => <li key={r.i} className="mt-1 flex flex-wrap items-center gap-2"><span>{t('prices.changedLine', { name: r.name, old: fmt(r.price), now: fmt(r.now!) })}</span>{use(r.i, r.now!, r.name)}</li>)}</ul>
        </section>
      )}
      {known.length > 0 && (
        <section aria-label={t('prices.last')} className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-sm">
          <h3 className="font-semibold">{t('prices.last')}</h3>
          <ul>{known.map((r) => {
            const p = Number(r.last!.prix)
            return <li key={r.i} className="mt-1 flex flex-wrap items-center gap-2"><span>{t('prices.lastLine', { name: r.name, price: fmt(p), qty: Number(r.last!.quantite), date: fmtDate(r.last!.date), doc: r.last!.numero })}</span>{!same(p, r.price) && use(r.i, p, r.name)}</li>
          })}</ul>
        </section>
      )}
    </>
  )
}
