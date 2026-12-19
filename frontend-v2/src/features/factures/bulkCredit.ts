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
 * A FULL credit note of an untouched invoice: every line, whole quantity, invoiced price, no stock movement.
 * An invoice that already has a credit note, or has no lines, goes through the single-document flow instead.
 */
export function fullCreditBody(prep: AvoirPrep, factureId: number, motif: string, dateAvoir: string): FullCredit {
  if (Number(prep.ttc_max) <= 0.0005) return { skip: 'nothing' }
  if (Number(prep.avoirs_ttc_deja) > 0.0005) return { skip: 'partial' }
  const lines = prep.lignes.filter((l) => Number(l.ht_max) > 0.0005 && Number(l.quantite) > 0)
  if (lines.length === 0) return { skip: 'noLines' }
  return { body: { facture_id: factureId, motif: motif.trim(), date_avoir: dateAvoir, lignes: lines.map((l) => ({ facture_ligne_id: l.id, quantite: Number(l.quantite), action_stock: 'AUCUN' })) } }
}
