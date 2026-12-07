import type { DevisLigne } from './devisApi'

/** One quoted line that is not in the catalogue yet, and what to create for it on conversion. */
export type NewProductDraft = {
  ligne_id: number; create: boolean; nom: string; unite: string; prix_vente_ht: string; famille: string; materiau_id: number | null
}

export const draftsFor = (lignes: DevisLigne[]): NewProductDraft[] =>
  lignes.filter((l) => l.produit_id == null && l.id != null).map((l) => ({
    ligne_id: l.id as number, create: true, nom: l.designation, unite: '', prix_vente_ht: String(l.prix_unitaire_ht ?? ''), famille: '', materiau_id: null,
  }))

/** Returns the first problem, or null when every product to create has what the catalogue needs. */
export function draftsError(drafts: NewProductDraft[], t: (k: string, o?: Record<string, string>) => string): string | null {
  for (const d of drafts) {
    if (!d.create) continue
    if (!d.nom.trim()) return t('quotes.np.needName')
    if (!d.unite.trim()) return t('quotes.np.needUnit', { nom: d.nom.trim() })
    const p = Number(d.prix_vente_ht.replace(',', '.'))
    if (!(p >= 0)) return t('quotes.np.needPrice', { nom: d.nom.trim() })
  }
  return null
}

export const draftsPayload = (drafts: NewProductDraft[]) =>
  drafts.filter((d) => d.create).map((d) => ({
    ligne_id: d.ligne_id, nom: d.nom.trim(), unite: d.unite.trim(), prix_vente_ht: Number(d.prix_vente_ht.replace(',', '.')),
    famille: d.famille.trim() || null, materiau_id: d.materiau_id,
  }))
