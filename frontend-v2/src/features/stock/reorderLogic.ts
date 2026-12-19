import type { Materiau } from '../../lib/queries'

export type Reorder = { id: number; code: string; nom: string; unite: string; stock: number; threshold: number; suggested: number; supplier: string; source?: ReorderSource }
export type ReorderSource = 'threshold' | 'mrp' | 'both'
/** A line of GET /api/mrp/run (materials whose net position, after open OFs and orders, is under the reorder point). */
export type MrpRow = { id: number; code?: string | null; nom: string; unite?: string | null; on_hand: number; reserved: number; incoming: number; reorder_point: number; net: number; suggested_qty: number; fournisseur_nom?: string | null }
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
    out.push({ id: m.id, code: m.code ?? '', nom: m.nom, unite: m.unite ?? '', stock, threshold, suggested, supplier: m.fournisseur ?? '', source: 'threshold' })
  }
  return out.sort((a, b) => a.stock / a.threshold - b.stock / b.threshold)
}

/**
 * Threshold suggestions + MRP shortages (stock minus what open work orders still need, plus incoming orders).
 * One line per material: when both flag it, the larger suggested quantity wins and the source is 'both'.
 */
export function mergeReorder(threshold: Reorder[], mrp: MrpRow[], suppliers: Record<number, string> = {}): Reorder[] {
  const byId = new Map<number, Reorder>(threshold.map((r) => [r.id, { ...r, source: 'threshold' as ReorderSource }]))
  for (const r of mrp) {
    const q = Number(r.suggested_qty) || 0
    if (q <= 0) continue
    const cur = byId.get(r.id)
    if (cur) byId.set(r.id, { ...cur, suggested: Math.max(cur.suggested, q), supplier: cur.supplier || r.fournisseur_nom || '', source: 'both' })
    else byId.set(r.id, { id: r.id, code: r.code ?? '', nom: r.nom, unite: r.unite ?? '', stock: Number(r.on_hand) || 0, threshold: Number(r.reorder_point) || 0, suggested: q, supplier: r.fournisseur_nom || suppliers[r.id] || '', source: 'mrp' })
  }
  return [...byId.values()].sort((a, b) => (a.threshold > 0 ? a.stock / a.threshold : 0) - (b.threshold > 0 ? b.stock / b.threshold : 0))
}
