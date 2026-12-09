import type { DevisLigne } from './devisApi'

/** One quoted line that is not in the catalogue yet, and what to create for it on conversion. */
export type NewProductDraft = {
  ligne_id: number; create: boolean; nom: string; unite: string; prix_vente_ht: string; famille: string; materiau_id: number | null
  /** Typed as a new product on the quote (otherwise a service line, kept as text unless ticked). */
  typed: boolean
}

/** Lines typed as new products are ticked (unit "pcs" by default); other free-text lines are services, unticked. */
export const draftsFor = (lignes: DevisLigne[]): NewProductDraft[] =>
  lignes.filter((l) => l.produit_id == null && l.id != null).map((l) => ({
    ligne_id: l.id as number, create: !!l.nouveau_produit, typed: !!l.nouveau_produit, nom: l.designation, unite: l.nouveau_produit ? 'pcs' : '',
    prix_vente_ht: String(l.prix_unitaire_ht ?? ''), famille: '', materiau_id: null,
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

/** Ticked lines with their details; an unticked line typed as a new product is sent as "do not create"
 *  (the server would otherwise create it automatically). */
export type DraftPayload =
  | { ligne_id: number; nom: string; unite: string; prix_vente_ht: number; famille: string | null; materiau_id: number | null }
  | { ligne_id: number; create: false }
export const draftsPayload = (drafts: NewProductDraft[]): DraftPayload[] =>
  drafts.flatMap((d): DraftPayload[] => (d.create
    ? [{ ligne_id: d.ligne_id, nom: d.nom.trim(), unite: d.unite.trim(), prix_vente_ht: Number(d.prix_vente_ht.replace(',', '.')), famille: d.famille.trim() || null, materiau_id: d.materiau_id }]
    : d.typed ? [{ ligne_id: d.ligne_id, create: false }] : []))
