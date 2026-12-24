import type { HistoryEvent } from '../../components/HistoryTimeline'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { isoToday } from '../../lib/dates'
import { reloadOnConflict, shownVersion } from '../../lib/version'

export type BCLigne = { id?: number; materiau_id: number | null; materiau_nom?: string | null; description: string; quantite: number; unite?: string | null }
export type BC = { fournisseur_email?: string | null; id: number; numero: string; fournisseur: string; statut: string; date_commande?: string | null; date_livraison_prevue?: string | null; da_numero?: string | null; notes?: string | null; lignes?: BCLigne[] }
export type BCPayload = { fournisseur: string; da_id: number | null; date_livraison_prevue: string | null; notes: string | null; lignes: { materiau_id: number | null; description: string; quantite: number; unite: string }[] }

/** Same rule as the "late orders" alert: the planned date is past and the goods are not all in. */
export const isLateBC = (b: Pick<BC, 'statut' | 'date_livraison_prevue'>) => !!b.date_livraison_prevue && b.date_livraison_prevue.slice(0, 10) < isoToday() && !['RECU', 'ANNULE', 'CANCELLED'].includes(b.statut)
export function useBCDate(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (d: string | null) => api(`/api/achats/bc/${id}/livraison`, { method: 'PUT', body: { date_livraison_prevue: d } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['bc'] }) })
}
export const useBCList = () => useQuery({ queryKey: ['bc'], queryFn: () => api<BC[]>('/api/achats/bc') })
export const useBC = (id: number) => useQuery({ queryKey: ['bc', id], queryFn: () => api<BC>(`/api/achats/bc/${id}`), enabled: Number.isFinite(id) })

const refresh = (qc: ReturnType<typeof useQueryClient>) => { for (const k of ['bc', 'br', 'da', 'mrp', 'materiaux']) qc.invalidateQueries({ queryKey: [k] }) }
export function useCreateBC() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: BCPayload) => api<{ id: number; bc_numero: string }>('/api/achats/bc', { method: 'POST', body: b }), onSuccess: () => refresh(qc) })
}
/** The server reads the new status from the query string (PUT /{id}/statut?statut=ENVOYE). */
export function useBCStatut(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (statut: string) => api(`/api/achats/bc/${id}/statut`, { method: 'PUT', params: { statut }, ifMatch: shownVersion(qc, ['bc', id]) }), onSuccess: () => refresh(qc), onError: reloadOnConflict(qc, ['bc', id]) })
}
export function useCancelBC(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (reason: string) => api(`/api/achats/bc/${id}/cancel`, { method: 'PUT', body: { reason } }), onSuccess: () => refresh(qc) })
}

export type BRLigne = { id: number; bc_ligne_id: number; description: string; unite?: string | null; materiau_id?: number | null; materiau_nom?: string | null; quantite_commandee: number; quantite_recue?: number | null; prix_unitaire?: number | null; prix_wac?: number | null }
export type BR = { id: number; numero: string; bc_id: number; bc_numero?: string; fournisseur?: string; fournisseur_id?: number | null; statut: string; date_reception?: string | null; posted_to_stock?: boolean; montant_ht?: number | null; lignes: BRLigne[] }
export type BRConfirmBody = { quantite_recue: number; prix_unitaire: number; notes: string | null; lignes: { br_ligne_id: number; quantite_recue: number; prix_unitaire: number; lot_numero?: string; date_expiration?: string }[] }
export const useBRList = () => useQuery({ queryKey: ['br'], queryFn: () => api<BR[]>('/api/achats/br') })
/** One reception with its lines (the detail screen no longer downloads every BR to show one). */
export const useBR = (id: number) => useQuery({ queryKey: ['br', id], queryFn: () => api<BR>(`/api/achats/br/${id}`), enabled: Number.isFinite(id) })
export function useConfirmBR(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: BRConfirmBody) => api(`/api/achats/br/${id}/confirmer`, { method: 'PUT', body: b }), onSuccess: () => refresh(qc) })
}
export function useCancelBR(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (reason: string) => api(`/api/achats/br/${id}/cancel`, { method: 'PUT', body: { reason } }), onSuccess: () => refresh(qc) })
}

export type FA = {
  nb_fichiers?: number
  id: number; fournisseur_id?: number | null; numero: string; fa_numero?: string; fournisseur?: string; numero_fournisseur?: string | null; date_facture: string; date_echeance?: string | null; statut: string; source?: string; montant_ht: number; montant_tva: number; timbre?: number | null; montant_ttc: number; montant_paye?: number | null; bc_numero?: string | null
  /** Withholding the payment form proposes (supplier's nature and rate, base TTC without stamp). */
  retenue_suggeree?: { nature: string; libelle: string; taux: number; base: number; montant: number; coche: boolean } | null; retenue_faite?: boolean }
export type FALigne = { id?: number; description: string; quantite: number; unite?: string | null; prix_unitaire_snapshot?: number | null; montant?: number | null; taux_tva?: number | null; montant_tva?: number | null }
export type FADetail = FA & { lignes?: FALigne[] }
export type BRAFacturer = { id: number; numero: string; date_reception?: string; bc_numero?: string; fournisseur_id: number | null; fournisseur_nom?: string; montant_ht: number }
export type FAFromBRsBody = { br_ids: number[]; numero_fournisseur?: string; date_facture: string; date_echeance: string; montant_papier?: number; ht_papier?: number; tva_papier?: number; taux_tva: number; notes: string | null }
export const useFAList = () => useQuery({ queryKey: ['fa'], queryFn: () => api<FA[]>('/api/achats/fa') })
export const useFA = (id: number) => useQuery({ queryKey: ['fa', id], queryFn: () => api<FADetail>(`/api/achats/fa/${id}`), enabled: Number.isFinite(id) })
/** Supplier invoice timeline (GET /api/achats/fa/{id}/historique): only buying/finance roles may read it. */
export const useFAHistorique = (id: number, enabled = true) =>
  useQuery({ queryKey: ['fa', id, 'historique'], queryFn: () => api<HistoryEvent[]>(`/api/achats/fa/${id}/historique`), enabled: enabled && Number.isFinite(id), retry: false })
export const useBRsAFacturer = () => useQuery({ queryKey: ['br-a-facturer'], queryFn: () => api<{ brs: BRAFacturer[]; litiges: { id: number; numero: string; litige_motif?: string; fournisseur_id: number }[] }>('/api/achats/br-a-facturer') })
export function useCreateFAFromBRs() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: FAFromBRsBody) => api<{ id: number; numero: string; ecart_papier?: number | null }>('/api/achats/fa/from-brs', { method: 'POST', body: b }),
    onSuccess: () => { for (const k of ['fa', 'br-a-facturer', 'br', 'supplier-balance']) qc.invalidateQueries({ queryKey: [k] }) },
  })
}

export type Paiement = { id: number; numero: string; fournisseur_nom?: string; date_paiement: string; montant_total: number; moyens?: string | null; factures?: string | null; disponible?: number | null; statut: string }
export type PaiementDetail = Paiement & { lignes: { id: number; methode: string; montant: number; reference?: string | null; banque?: string | null; statut?: string; date_echeance?: string | null }[]; affectations: { id: number; fa_id: number; fa_numero?: string; montant: number }[] }
export type PaiementBody = {
  fournisseur_id: number; date_paiement: string; notes: string | null; auto: false; confirmer_especes?: boolean
  lignes: { methode: string; montant: number; reference?: string; banque?: string; date_echeance?: string; fa_id?: number }[]
  affectations: { fa_id: number; montant: number }[]
}
export const usePaiements = () => useQuery({ queryKey: ['paiements'], queryFn: () => api<Paiement[]>('/api/achats/paiements') })
export const usePaiement = (id: number | null) => useQuery({ queryKey: ['paiements', id], enabled: id != null, queryFn: () => api<PaiementDetail>(`/api/achats/paiements/${id}`) })
export function useCreatePaiement() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: PaiementBody) => api<{ id: number; numero: string }>('/api/achats/paiements', { method: 'POST', body: b }),
    onSuccess: () => { for (const k of ['paiements', 'fa', 'br-a-facturer']) qc.invalidateQueries({ queryKey: [k] }) },
  })
}

export type DA = {
  motif_refus?: string | null
 
  id: number; numero: string; da_numero?: string; materiau_id?: number | null; materiau_nom?: string | null; description: string; objet?: string | null
  quantite: number; unite?: string | null; urgence: string; statut: string; notes?: string | null; demandeur_nom?: string | null; of_numero?: string | null
  fournisseur_id?: number | null; fournisseur_nom?: string | null; bc?: { id?: number; bc_numero?: string; statut?: string; br_numero?: string } | null
}
export type DAPayload = { materiau_id?: number; description: string; objet?: string; quantite: number; unite: string; urgence: string; notes?: string }
export const useDAList = () => useQuery({ queryKey: ['da'], queryFn: () => api<DA[]>('/api/achats/da') })
const refreshDA = (qc: ReturnType<typeof useQueryClient>) => { for (const k of ['da', 'bc', 'br', 'mrp']) qc.invalidateQueries({ queryKey: [k] }) }
export function useCreateDA() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: DAPayload) => api<{ id: number; da_numero: string }>('/api/achats/da', { method: 'POST', body: b }), onSuccess: () => refreshDA(qc) })
}
export function useUpdateDA(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: Record<string, unknown>) => api<{ message?: string }>(`/api/achats/da/${id}`, { method: 'PUT', body: b }), onSuccess: () => refreshDA(qc) })
}
export function useCancelDA(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (reason: string) => api(`/api/achats/da/${id}/cancel`, { method: 'PUT', body: { reason } }), onSuccess: () => refreshDA(qc) })
}

export type DPOffre = { ligne_id: number; fournisseur_id: number; prix_unitaire: number; delai_jours?: number | null }
export type DPLigne = { id: number; materiau_id?: number | null; description: string; quantite: number; unite?: string | null; dernier_prix_min?: number | null; offres: Record<string, DPOffre>; meilleur_fournisseur_id?: number | null; meilleur_prix?: number | null }
export type DP = { id: number; numero: string; objet?: string | null; statut: string; date_limite?: string | null; notes?: string | null; nb_lignes?: number; nb_fournisseurs?: number; nb_reponses?: number; fournisseurs?: string | null }
export type DPDetail = DP & { lignes: DPLigne[]; fournisseurs: { fournisseur_id: number; nom: string }[]; bcs: { id: number; numero: string; fournisseur?: string; statut?: string }[] }
export type DPCreateBody = { objet?: string; date_limite?: string; notes?: string; fournisseur_ids: number[]; lignes: { da_id?: number; materiau_id: number | null; description: string; quantite: number; unite: string }[] }
const DPBASE = '/api/achats/demandes-prix'
const refreshDP = (qc: ReturnType<typeof useQueryClient>) => { for (const k of ['rfq', 'bc', 'da', 'mrp']) qc.invalidateQueries({ queryKey: [k] }) }
export const useDPList = () => useQuery({ queryKey: ['rfq'], queryFn: () => api<DP[]>(DPBASE) })
export const useDPDetail = (id: number) => useQuery({ queryKey: ['rfq', id], queryFn: () => api<DPDetail>(`${DPBASE}/${id}`), enabled: Number.isFinite(id) })
export function useCreateDP() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: DPCreateBody) => api<{ id: number }>(DPBASE, { method: 'POST', body: b }), onSuccess: () => refreshDP(qc) })
}
export function useSaveOffre(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: { fournisseur_id: number; offres: { ligne_id: number; prix_unitaire: number | null; delai_jours?: number }[] }) => api(`${DPBASE}/${id}/offres`, { method: 'PUT', body: b }), onSuccess: () => refreshDP(qc) })
}
export function useCommanderDP(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: { choix: { ligne_id: number; fournisseur_id: number }[]; date_livraison_prevue?: string }) => api<{ ok: boolean; bcs: { id: number; numero: string; fournisseur: string; montant: number }[]; non_commandees: string[] }>(`${DPBASE}/${id}/commander`, { method: 'POST', body: b }),
    onSuccess: () => refreshDP(qc),
  })
}
export function useAnnulerDP(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: () => api(`${DPBASE}/${id}/annuler`, { method: 'POST' }), onSuccess: () => refreshDP(qc) })
}

export type MRPRow = { id: number; code?: string; nom: string; unite?: string | null; on_hand: number; reserved: number; incoming: number; requested?: number; reorder_point: number; reorder_qty: number; net: number; suggested_qty: number; action: string | null }
export type MRPResult = { rows: MRPRow[]; nb_suggestions: number; total_materials: number }
export const useMRP = (includeOk: boolean) => useQuery({ queryKey: ['mrp', includeOk], queryFn: () => api<MRPResult>('/api/mrp/run', { params: { include_ok: includeOk ? 'true' : undefined } }) })
export function useCreateDABulk() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (lines: { materiau_id: number; quantite: number; fournisseur_id?: number }[]) => api<{ created: number; das: { id: number; numero: string }[] }>('/api/mrp/create-da-bulk', { method: 'POST', body: { lines } }),
    onSuccess: () => { for (const k of ['da', 'mrp']) qc.invalidateQueries({ queryKey: [k] }) },
  })
}

/** Three-way match of a purchase invoice: ordered / received / invoiced, per line. */
export type MatchStatut = 'OK' | 'QTE' | 'PRIX' | 'QTE_PRIX' | 'SANS_BC'
export type MatchLigne = { fa_ligne_id: number; description: string; bc_ligne_id: number | null; qte_commandee: number | null; prix_commande: number | null; qte_recue: number | null; qte_facturee: number; prix_facture: number; statut: MatchStatut }
export type Rapprochement = { lignes: MatchLigne[]; ok: boolean; nb_ecarts: number }
export const useFARapprochement = (id: number) =>
  useQuery({ queryKey: ['fa', id, 'rapprochement'], queryFn: () => api<Rapprochement>(`/api/achats/fa/${id}/rapprochement`), enabled: Number.isFinite(id), retry: false })
