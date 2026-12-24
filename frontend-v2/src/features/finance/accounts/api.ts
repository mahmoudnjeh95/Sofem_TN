import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from '../../../lib/api'
import { money } from '../../../lib/format'

// Roles as enforced by backend/routes/tresorerie_comptes.py.
export const FIN_ROLES = ['ADMIN', 'MANAGER', 'FINANCE'] // read the accounts, post transfers, cash counts, reconciliation
export const CHIEF_ROLES = ['ADMIN', 'MANAGER'] // create/edit accounts, manual movements, reversals, banks
export const ADMIN_ROLES = ['ADMIN'] // close or reopen the period

/** Categories accepted by POST /api/tresorerie/mouvements. */
export const MANUAL_CATEGORIES = ['FRAIS_BANCAIRES', 'AGIOS', 'INTERETS', 'APPORT', 'PRELEVEMENT', 'IMPOTS', 'CNSS', 'SALAIRES', 'CHARGES', 'AUTRE'] as const
/** Every category a ledger line can carry (derived ones included). */
export const LEDGER_CATEGORIES = ['REGLEMENT_CLIENT', 'REGLEMENT_FOURNISSEUR', 'REMBOURSEMENT_CLIENT', 'VIREMENT', 'ECART_CAISSE', ...MANUAL_CATEGORIES] as const
/** Denominations of the cash count (TND). */
export const BILLETS = ['50', '20', '10', '5', '2', '1', '0.5', '0.2', '0.1', '0.05'] as const

export type Compte = {
  id: number; code: string; nom: string; type: 'CAISSE' | 'BANQUE'; banque_id: number | null; banque_nom?: string | null
  rib: string | null; solde_initial: number; date_ouverture: string; par_defaut: boolean; actif: boolean
  solde: number; non_rapproches: number; dernier_arrete: string | null
}
export type ComptesResp = { comptes: Compte[]; total_caisse: number; total_banque: number; total: number; periode_cloturee_au: string | null }
export type Banque = { id: number; code: string; nom: string; actif: boolean; code_rib?: string | null }
export type Mouvement = {
  id: number; compte_id: number; date_mvt: string; sens: 'ENTREE' | 'SORTIE'; montant: number; libelle: string | null
  tiers: string | null; reference: string | null; categorie: string | null; source_type: string | null; source_id: number | null
  nature: 'ORIG' | 'ANNUL'; contrepasse_de: number | null; rapproche: boolean; date_rapprochement: string | null
  solde: number; lien_releve: number
}
export type Releve = { compte: Compte; du: string; au: string; solde_ouverture: number; total_entrees: number; total_sorties: number; solde_cloture: number; mouvements: Mouvement[] }
export type Virement = {
  id: number; numero: string; type: 'VERSEMENT' | 'RETRAIT' | 'VIREMENT'; compte_source_id: number; compte_dest_id: number
  montant: number; date_virement: string; reference: string | null; libelle: string | null; statut: 'VALIDE' | 'ANNULE'
  source_nom: string; dest_nom: string
}
export type Arrete = {
  id: number; numero: string; compte_id: number; compte_nom: string; date_arrete: string; solde_theorique: number
  montant_compte: number; ecart: number; billetage: Record<string, number> | null; justification: string | null
}
export type LigneReleve = { id: number; compte_id: number; date_operation: string; libelle: string | null; montant: number; mouvement_id: number | null }
export type Rapprochement = { lignes_non_rapprochees: LigneReleve[]; mouvements_non_rapproches: Mouvement[]; dernier_releve: string | null }
export type ImportResp = Rapprochement & { importees: number; doublons: number; rapprochees: number }

export const ACCT = 'acct'

export function useComptes() {
  return useQuery({ queryKey: [ACCT, 'comptes'], queryFn: () => api<ComptesResp>('/api/tresorerie/comptes') })
}
export function useBanques(enabled = true) {
  return useQuery({ queryKey: [ACCT, 'banques'], queryFn: () => api<Banque[]>('/api/tresorerie/banques'), enabled })
}
export function useVirements(enabled = true) {
  return useQuery({ queryKey: [ACCT, 'virements'], queryFn: () => api<Virement[]>('/api/tresorerie/virements'), enabled })
}
export function useReleve(cid: number, du?: string, au?: string) {
  return useQuery({
    queryKey: [ACCT, 'releve', cid, du ?? '', au ?? ''],
    queryFn: () => api<Releve>(`/api/tresorerie/comptes/${cid}/releve`, { params: { du, au } }),
  })
}
export function useArretes(cid: number) {
  return useQuery({ queryKey: [ACCT, 'arretes', cid], queryFn: () => api<Arrete[]>('/api/tresorerie/arretes', { params: { compte_id: cid } }) })
}
export function useRapprochement(cid: number) {
  return useQuery({ queryKey: [ACCT, 'rapprochement', cid], queryFn: () => api<Rapprochement>(`/api/tresorerie/comptes/${cid}/rapprochement`) })
}

/** Every write here moves balances, so all account views are refreshed together. */
export const refreshAccounts = (qc: QueryClient) => qc.invalidateQueries({ queryKey: [ACCT] })
export const useRefresh = () => {
  const qc = useQueryClient()
  return () => refreshAccounts(qc)
}

/** Transfer type, derived the same way as the server (create_virement). */
export function virementType(src: Pick<Compte, 'type'>, dst: Pick<Compte, 'type'>): Virement['type'] {
  if (src.type === 'CAISSE' && dst.type === 'BANQUE') return 'VERSEMENT'
  if (src.type === 'BANQUE' && dst.type === 'CAISSE') return 'RETRAIT'
  return 'VIREMENT'
}

/** dd/mm/yyyy from an ISO date (or datetime). Empty for missing values. */
export function fmtDay(iso?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

/** TND amount with 3 decimals, in the current language. */
export const tnd = (n: number | null | undefined, lang: string) => money(Number(n ?? 0), 'TND', lang)

/** Rounds to millimes so that float sums compare cleanly. */
export const r3 = (n: number) => Math.round(n * 1000) / 1000

export const isSameAmount = (a: number, b: number) => Math.abs(a - b) < 0.0005
