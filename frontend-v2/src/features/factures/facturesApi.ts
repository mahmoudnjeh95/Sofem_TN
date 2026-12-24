import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { reloadOnConflict, shownVersion } from '../../lib/version'
import { useServerList } from '../../components/data-table'

export type Facture = {
  id: number; numero: string; client_id?: number | null; client_name?: string; date_facture: string; date_echeance?: string | null; statut: string
  montant_ht: number; montant_fodec?: number; montant_tva: number; timbre?: number; montant_ttc: number; montant_paye: number; reste_a_payer: number; en_attente?: number | null; en_attente_numeros?: string | null
  bl_numeros?: string | null; of_numero?: string | null; commande_numero?: string | null
  regime_tva?: string | null; mention_fiscale?: string | null
  /** BL, OF, ACOMPTE (down-payment invoice on a customer order), OUVERTURE… */
  source?: string | null
  /** Non-cash parts of montant_paye: credit notes, customer withholding, write-offs. */
  montant_avoir?: number; montant_retenue?: number; montant_abandon?: number
}
export type FactureLigne = { id?: number; produit_id?: number | null; acompte_facture_id?: number | null; designation: string; quantite: number; prix_unitaire_ht: number; remise_pct?: number; taux_tva?: number; montant_ht?: number; bl_numero?: string | null }
export type FactureDetail = Facture & {
  lignes: FactureLigne[]; tva_recap: { taux_tva: number; base: number; montant_tva: number }[]; bls: { id: number; numero: string; date_livraison?: string }[]
}
export type FactureStats = { total: number; brouillon: number; envoyee: number; partielle: number; payee: number; total_ttc: number; total_paye: number; total_du: number; en_retard?: number }
export type BLAFacturer = { id: number; numero: string; client_id: number; client_nom?: string; date_livraison?: string; montant_ht?: number; montant_ttc?: number; commande_numero?: string | null }
export type ClientAFacturer = { client_id: number; client_nom: string; nb_bl: number; montant_ttc: number }
/** An issued down-payment invoice of the customer, not yet deducted. `deduit`: deducted on this invoice; `suggere`: it belongs to one of the BLs' orders. */
export type AcompteLibre = { id: number; numero: string; date_facture: string; montant_ht: number; montant_ttc: number; commande_numero?: string | null; deduit: boolean; suggere?: boolean }
export type Estimate = { totaux: { montant_ht: number; montant_fodec: number; montant_tva: number; timbre: number; montant_ttc: number }; tva_recap: { taux_tva: number; base: number; montant_tva: number }[]; acomptes?: AcompteLibre[] }
export const FACTURE_STATUTS = ['BROUILLON', 'ENVOYEE', 'EN_REGLEMENT', 'PARTIELLE', 'PAYEE', 'ANNULEE']

export const useFactures = () => useQuery({ queryKey: ['factures'], queryFn: () => api<Facture[]>('/api/factures') })
/** One server-side page of invoices (search / status / sort / paging done by the API); `serverPaging` feeds DataTable. */
const FACTURE_SORTABLE = ['numero', 'client', 'date', 'echeance', 'ttc', 'reste', 'statut']
export const useFacturesPage = (statut?: string | null) => useServerList<Facture>('factures', '/api/factures', 'factures', { sortable: FACTURE_SORTABLE, initialFacets: statut ? { statut } : undefined })
export const useFacturesStats = () => useQuery({ queryKey: ['factures-stats'], queryFn: () => api<FactureStats>('/api/factures/stats'), retry: false })
export type FactureEvent = { type: 'CREATION' | 'ENCAISSEMENT' | 'CHEQUE' | 'ESPECES' | 'AVOIR' | 'RETENUE' | 'ABANDON'; date?: string | null; numero?: string | null; montant?: number | null; statut?: string | null; detail?: string | null }
export const useFactureHistorique = (id: number) =>
  useQuery({ queryKey: ['factures', id, 'historique'], queryFn: () => api<FactureEvent[]>(`/api/factures/${id}/historique`), enabled: Number.isFinite(id), retry: false })
/** Versions of an issued invoice replaced by a price change, newest first. */
export type FactureVersion = { id: number; created_at: string; motif: string; par_nom?: string | null; montant_ttc: number }
export const useFactureVersions = (id: number) =>
  useQuery({ queryKey: ['factures', id, 'versions'], queryFn: () => api<FactureVersion[]>(`/api/factures/${id}/versions`), enabled: Number.isFinite(id), retry: false })
export const useFacture = (id: number) => useQuery({ queryKey: ['factures', id], queryFn: () => api<FactureDetail>(`/api/factures/${id}`), enabled: Number.isFinite(id) })
export const useBLsAFacturer = (clientId?: number | null) =>
  useQuery({ queryKey: ['bl-a-facturer', clientId ?? null], queryFn: () => api<{ bls: BLAFacturer[]; clients: ClientAFacturer[] }>('/api/factures/bl-a-facturer', { params: { client_id: clientId ?? undefined } }) })
/** One draft waiting to be made: a customer's delivered notes, a finished order, or a finished work order without one. */
export type ToInvoice = { cle: string; type: 'BL' | 'COMMANDE' | 'OF'; id: number; client_id: number | null; client_nom: string | null; bl_ids: number[]; documents: string[]; depuis: string | null; montant_ht: number; blocage: string | null }
export const useToInvoice = () => useQuery({ queryKey: ['a-facturer'], queryFn: () => api<ToInvoice[]>('/api/factures/a-facturer') })
export function useCreateDraft() {
  const qc = useQueryClient()
  return useMutation({
    // The ordinary endpoints with their defaults: today's date, the customer's term, the order's down payments deducted.
    mutationFn: (r: ToInvoice) => r.type === 'BL' ? api<{ id: number }>('/api/factures/from-bls', { method: 'POST', body: { bl_ids: r.bl_ids } })
      : api<{ id: number }>(`/api/factures/${r.type === 'OF' ? 'from-of' : 'from-commande'}/${r.id}`, { method: 'POST', body: {} }),
    onSettled: () => refreshFactures(qc),
  })
}
/** `acompteIds` null: the down-payments of the BLs' orders are deducted (server default). */
export const useEstimate = (ids: number[], acompteIds: number[] | null = null) =>
  useQuery({
    queryKey: ['estimate-bls', [...ids].sort(), acompteIds ? [...acompteIds].sort() : null], enabled: ids.length > 0,
    queryFn: () => api<Estimate>('/api/factures/estimate-bls', { method: 'POST', body: { bl_ids: ids, acompte_ids: acompteIds } }),
  })

export const refreshFactures = (qc: ReturnType<typeof useQueryClient>) => {
  // document-chain: the Devis → Commande → BL → Facture band shows the final number once issued
  for (const k of ['factures', 'factures-stats', 'a-facturer', 'commande-a-facturer', 'eligible-ofs', 'bl-a-facturer', 'bl', 'commandes', 'document-chain', 'acomptes', 'venc-open']) qc.invalidateQueries({ queryKey: [k] })
}
export function useFactureStatut(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arg: string | { statut: string; date_facture?: string }) =>
      api(`/api/factures/${id}/statut`, { method: 'PUT', body: typeof arg === 'string' ? { statut: arg } : arg, ifMatch: shownVersion(qc, ['factures', id]) }),
    onSuccess: () => refreshFactures(qc),
    onError: reloadOnConflict(qc, ['factures', id]),
  })
}
export function useDeleteFacture(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: () => api(`/api/factures/${id}`, { method: 'DELETE' }), onSuccess: () => refreshFactures(qc) })
}
export type FromBLsBody = { bl_ids: number[]; date_facture: string; date_echeance: string; notes: string | null; acompte_ids?: number[] | null }
export function useCreateFromBLs() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: FromBLsBody) => api<{ id: number }>('/api/factures/from-bls', { method: 'POST', body: b }), onSuccess: () => refreshFactures(qc) })
}

export type EligibleOF = { id: number; numero: string; quantite: number; client_id?: number | null; client_nom?: string; produit_nom?: string }
export const useEligibleOFs = (enabled: boolean) =>
  useQuery({ queryKey: ['eligible-ofs'], queryFn: () => api<EligibleOF[]>('/api/factures/eligible-ofs'), enabled })
export type FromOFBody = { date_facture: string; date_echeance: string; notes: string | null; prix_unitaire_ht?: number }
export function useCreateFromOF() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: ({ ofId, body }: { ofId: number; body: FromOFBody }) => api<{ id: number }>(`/api/factures/from-of/${ofId}`, { method: 'POST', body }), onSuccess: () => { refreshFactures(qc); qc.invalidateQueries({ queryKey: ['eligible-ofs'] }) } })
}

export type PrepLigne = { id: number; designation: string; quantite: number; prix_unitaire_ht: number; montant_ht: number; qte_retour_deja: number; qte_retour_max: number; ht_max: number; qte_max?: number; stockable: boolean }
export type AvoirPrep = { lignes: PrepLigne[]; ttc_max: number; avoirs_ttc_deja: number; sans_lignes?: boolean; ht_max?: number }
export type AvoirBody = {
  facture_id: number; motif: string; date_avoir: string
  lignes?: { facture_ligne_id: number; quantite: number; action_stock: string; prix_unitaire_ht?: number }[]
  montant_ht?: number; taux_tva?: number; designation?: string
}
export const useAvoirPrep = (factureId: number, enabled: boolean) =>
  useQuery({ queryKey: ['avoir-prep', factureId], queryFn: () => api<AvoirPrep>(`/api/avoirs/preparation/${factureId}`), enabled, gcTime: 0 })
export function useCreateAvoir() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: AvoirBody) => api<{ id: number; numero?: string }>('/api/avoirs', { method: 'POST', body: b }), onSuccess: () => { refreshFactures(qc); qc.invalidateQueries({ queryKey: ['creances'] }) } })
}

/** Cancel one draft invoice from the list (the number, if any, is kept; the server refuses anything not cancellable). */
export function useCancelDraftRow() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (id: number) => api(`/api/factures/${id}/statut`, { method: 'PUT', body: { statut: 'ANNULEE' } }), onSuccess: () => refreshFactures(qc) })
}
