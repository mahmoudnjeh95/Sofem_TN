import type { AutoRule } from '../../lib/autofill'
import { addDays } from '../../lib/dates'
import type { Produit } from '../../lib/queries'

export type Head = { client_id: number | null; client_nom: string; date_devis: string; date_validite: string; notes: string
  /** Orders only: the customer's own order number. */
  reference_client?: string }
/** `nouveau_produit`: the article was typed as a product that is not in the catalogue yet (created once ordered). */
export type Line = { produit_id: number | null; designation: string; unite?: string; quantite?: number; prix_unitaire_ht?: number; nouveau_produit?: boolean }

/** Quote validity defaults to 30 days after the quote date (same default as the server). */
export const headRules: AutoRule<Head>[] = [
  { source: 'date_devis', clears: ['date_validite'], keepsSaved: true, fills: (d) => ({ date_validite: addDays(String(d), 30) }) },
]

/** Picking a catalogue item fills description, unit and unit price (all editable). */
export const lineRules: AutoRule<Line>[] = [
  {
    source: 'produit_id',
    clears: ['designation', 'unite', 'prix_unitaire_ht'],
    fills: (id, ctx: { produits: Produit[] }) => {
      const p = ctx.produits.find((x) => x.id === id)
      if (!p) return {}
      const out: Partial<Line> = { designation: p.nom, unite: p.unite ?? undefined }
      if (p.prix_vente_ht != null) out.prix_unitaire_ht = Number(p.prix_vente_ht)
      return out
    },
  },
]
