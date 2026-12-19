import type { AvoirBody, AvoirPrep, Facture } from './facturesApi'

/** Roles of POST /api/avoirs (backend FINANCE_ROLES). */
export const canBulkCredit = (role: string) => ['ADMIN', 'MANAGER', 'FINANCE'].includes(role)

/** Statuses on which the single flow offers a credit note (FactureDetailPage). */
export const CREDITABLE_STATUTS = ['ENVOYEE', 'EN_REGLEMENT', 'PARTIELLE', 'PAYEE']

/**
 * Row-level pre-filter: issued, and not already credited up to the whole amount (the stamp duty is never credited).
 * Only a pre-filter: the server (and the preparation call) have the last word.
 */
export const isCreditEligible = (f: Facture) =>
  CREDITABLE_STATUTS.includes(f.statut) && Number(f.montant_avoir ?? 0) < Number(f.montant_ttc) - Number(f.timbre ?? 0) - 0.0005

export type FullCredit = { body: AvoirBody } | { skip: 'nothing' | 'partial' | 'noLines' }

/**
 * A credit note for everything still creditable on an invoice, built from the preparation data (the server stays the judge):
 * - lines: every line with something left, at its REMAINING quantity (qte_max; the whole quantity when untouched), invoiced price, no stock movement;
 * - header-only invoice: the remaining HT amount (the server applies the invoice's own VAT rate).
 * Nothing left, or data the server did not expose to compute it, is skipped, never guessed.
 */
export function fullCreditBody(prep: AvoirPrep, factureId: number, motif: string, dateAvoir: string): FullCredit {
  if (Number(prep.ttc_max) <= 0.0005) return { skip: 'nothing' }
  const base = { facture_id: factureId, motif: motif.trim(), date_avoir: dateAvoir }
  const partlyCredited = Number(prep.avoirs_ttc_deja) > 0.0005
  if (prep.lignes.length === 0) {
    if (!prep.sans_lignes) return { skip: 'noLines' }
    const ht = Number(prep.ht_max)
    if (!(ht > 0.0005)) return { skip: 'nothing' }
    return { body: { ...base, montant_ht: ht } }
  }
  const lines: { facture_ligne_id: number; quantite: number; action_stock: string }[] = []
  for (const l of prep.lignes) {
    if (Number(l.ht_max) <= 0.0005) continue
    const qte = l.qte_max !== undefined ? Number(l.qte_max) : partlyCredited ? 0 : Number(l.quantite)
    if (qte > 0) lines.push({ facture_ligne_id: l.id, quantite: qte, action_stock: 'AUCUN' })
  }
  if (lines.length === 0) return { skip: partlyCredited && prep.lignes.some((l) => l.qte_max === undefined) ? 'partial' : 'nothing' }
  return { body: { ...base, lignes: lines } }
}
