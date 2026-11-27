import type { AutoRule } from '../../lib/autofill'
import type { Client, Produit } from '../../lib/queries'

export type Head = { client_id: number | null; commande_id: number | null; date_livraison: string; destinataire: string; adresse: string; notes: string }
export type Line = { produit_id: number | null; designation: string; unite?: string; quantite?: number; prix_unitaire_ht?: number; remise_pct?: number }

/** Customer → recipient and delivery address (editable). */
export const headRules: AutoRule<Head>[] = [
  {
    source: 'client_id',
    clears: ['destinataire', 'adresse'],
    fills: (id, ctx: { clients: Client[] }) => {
      const c = ctx.clients.find((x) => x.id === id)
      return c ? { destinataire: c.nom, adresse: [c.adresse, c.ville].filter(Boolean).join(', ') } : {}
    },
  },
]

/** Item → description, unit and (indicative) price. */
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
