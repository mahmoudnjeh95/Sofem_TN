import type { Materiau } from '../../lib/queries'

export type Reorder = { id: number; code: string; nom: string; unite: string; stock: number; threshold: number; suggested: number; supplier: string }
type M = Materiau & { reorder_point?: number | null; reorder_qty?: number | null; actif?: boolean | null }

/**
 * Items at or below their reorder point (or under their minimum when none is set), with a suggested quantity:
 * the configured reorder quantity, else enough to reach twice the threshold. Most urgent (lowest cover) first.
 */
export function reorderSuggestions(mats: Materiau[]): Reorder[] {
  const out: Reorder[] = []
  for (const m of mats as M[]) {
    if (m.actif === false) continue
    const min = Number(m.stock_minimum ?? 0)
    const rp = Number(m.reorder_point ?? 0)
    const threshold = rp > 0 ? rp : min
    const stock = Number(m.stock_actuel ?? 0)
    if (threshold <= 0 || stock > threshold || (rp <= 0 && stock >= min)) continue
    const rq = Number(m.reorder_qty ?? 0)
    const suggested = rq > 0 ? rq : Math.max(Math.ceil(threshold * 2 - stock), 1)
    out.push({ id: m.id, code: m.code ?? '', nom: m.nom, unite: m.unite ?? '', stock, threshold, suggested, supplier: m.fournisseur ?? '' })
  }
  return out.sort((a, b) => a.stock / a.threshold - b.stock / b.threshold)
}
