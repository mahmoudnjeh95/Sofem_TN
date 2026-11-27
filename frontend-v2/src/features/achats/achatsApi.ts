import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'

export type BCLigne = { id?: number; materiau_id: number | null; materiau_nom?: string | null; description: string; quantite: number; unite?: string | null }
export type BC = { id: number; numero: string; fournisseur: string; statut: string; date_commande?: string | null; date_livraison_prevue?: string | null; da_numero?: string | null; notes?: string | null; lignes?: BCLigne[] }
export type BCPayload = { fournisseur: string; da_id: number | null; date_livraison_prevue: string | null; notes: string | null; lignes: { materiau_id: number | null; description: string; quantite: number; unite: string }[] }

export const useBCList = () => useQuery({ queryKey: ['bc'], queryFn: () => api<BC[]>('/api/achats/bc') })
export const useBC = (id: number) => useQuery({ queryKey: ['bc', id], queryFn: () => api<BC>(`/api/achats/bc/${id}`), enabled: Number.isFinite(id) })

const refresh = (qc: ReturnType<typeof useQueryClient>) => { for (const k of ['bc', 'br', 'da', 'materiaux']) qc.invalidateQueries({ queryKey: [k] }) }
export function useCreateBC() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: BCPayload) => api<{ id: number; bc_numero: string }>('/api/achats/bc', { method: 'POST', body: b }), onSuccess: () => refresh(qc) })
}
/** The server reads the new status from the query string (PUT /{id}/statut?statut=ENVOYE). */
export function useBCStatut(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (statut: string) => api(`/api/achats/bc/${id}/statut`, { method: 'PUT', params: { statut } }), onSuccess: () => refresh(qc) })
}
export function useCancelBC(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (reason: string) => api(`/api/achats/bc/${id}/cancel`, { method: 'PUT', body: { reason } }), onSuccess: () => refresh(qc) })
}

export type BRLigne = { id: number; bc_ligne_id: number; description: string; unite?: string | null; materiau_id?: number | null; materiau_nom?: string | null; quantite_commandee: number; quantite_recue?: number | null; prix_unitaire?: number | null; prix_wac?: number | null }
export type BR = { id: number; numero: string; bc_id: number; bc_numero?: string; fournisseur?: string; statut: string; date_reception?: string | null; posted_to_stock?: boolean; montant_ht?: number | null; lignes: BRLigne[] }
export type BRConfirmBody = { quantite_recue: number; prix_unitaire: number; notes: string | null; lignes: { br_ligne_id: number; quantite_recue: number; prix_unitaire: number; lot_numero?: string; date_expiration?: string }[] }
export const useBRList = () => useQuery({ queryKey: ['br'], queryFn: () => api<BR[]>('/api/achats/br') })
export function useConfirmBR(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: BRConfirmBody) => api(`/api/achats/br/${id}/confirmer`, { method: 'PUT', body: b }), onSuccess: () => refresh(qc) })
}
export function useCancelBR(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (reason: string) => api(`/api/achats/br/${id}/cancel`, { method: 'PUT', body: { reason } }), onSuccess: () => refresh(qc) })
}
