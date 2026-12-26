import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { useServerList } from '../../components/data-table'

export type BL = {
  id: number; numero: string; type_bl: 'STOCK' | 'OF' | string; statut: string; client_id?: number | null; client_nom?: string | null
  commande_numero?: string | null; of_numero?: string | null; produit_nom?: string | null; quantite?: number | null
  date_livraison?: string | null; destinataire?: string | null; adresse?: string | null; montant_ht?: number | null
  montant_ttc?: number | null; facture_numero?: string | null; marge?: number | null
  /** OF delivery notes: quantity actually delivered (set when delivered). */
  quantite_livree?: number | null
}
export type BLLigne = { id: number; produit_id?: number | null; materiau_id?: number | null; commande_ligne_id?: number | null; remise_pct?: number | null; unite?: string | null; designation: string; quantite: number; quantite_livree?: number | null; prix_unitaire_ht?: number | null; montant_ht?: number | null; lots?: { lot_numero?: string | null; quantite: number }[] }
export type BLDetail = BL & { lignes: BLLigne[]; client_email?: string | null }

/** Body of POST /api/bl/stock. `prix_unitaire_ht` is only sent when the user typed it (otherwise the server prices the line). */
export type BLStockPayload = {
  client_id: number; commande_id: number | null; date_livraison: string; destinataire: string | null; adresse: string | null; notes: string | null
  lignes: { produit_id: number | null; designation: string; quantite: number; remise_pct: number; prix_unitaire_ht?: number; commande_ligne_id?: number | null }[]
}

export const useBLList = () => useQuery({ queryKey: ['bl'], queryFn: () => api<BL[]>('/api/bl') })
export const BL_STATUTS = ['DRAFT', 'LIVRE_PARTIEL', 'LIVRE', 'ANNULE']
const BL_SORTABLE = ['numero', 'type', 'client', 'commande', 'date', 'ttc', 'facture', 'statut']
/** One server-side page of delivery notes (search / status / type / sort / paging done by the API). */
export const useBLPage = () => useServerList<BL>('bl', '/api/bl', 'bl', { sortable: BL_SORTABLE })
export const useBL = (id: number) => useQuery({ queryKey: ['bl', id], queryFn: () => api<BLDetail>(`/api/bl/${id}/detail`), enabled: Number.isFinite(id) })

const refresh = (qc: ReturnType<typeof useQueryClient>) => {
  qc.invalidateQueries({ queryKey: ['bl'] })
  qc.invalidateQueries({ queryKey: ['commandes'] })
}

export function useCreateBLStock() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: BLStockPayload) => api<{ id: number }>('/api/bl/stock', { method: 'POST', body: b }), onSuccess: () => refresh(qc) })
}
export function useValiderBL(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ forcer, lignes }: { forcer: boolean; lignes?: LigneLivree[] }) => api(`/api/bl/${id}/valider`, { method: 'POST', body: { ...(forcer ? { forcer: true } : {}), ...(lignes ? { lignes } : {}) } }),
    onSuccess: () => refresh(qc),
  })
}
/** Row-level variants for bulk actions (the id is not known when the hook is created). */
export function useValiderBLRow() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (id: number) => api(`/api/bl/${id}/valider`, { method: 'POST', body: {} }), onSuccess: () => refresh(qc) })
}
export function useAnnulerBLRow() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: ({ id, reason }: { id: number; reason: string }) => api(`/api/bl/${id}/annuler-stock`, { method: 'POST', body: { reason } }), onSuccess: () => refresh(qc) })
}
export function useAnnulerBL(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (reason: string) => api(`/api/bl/${id}/annuler-stock`, { method: 'POST', body: { reason } }), onSuccess: () => refresh(qc) })
}
export function useBLFromCommande() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (commandeId: number) => api<{ id: number }>(`/api/bl/from-commande/${commandeId}`, { method: 'POST', body: {} }), onSuccess: () => refresh(qc) })
}

export type LivrerBody = { destinataire: string; adresse: string; date_livraison: string; notes: string | null; quantite_livree: number | null }
export function useLivrerOF(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: LivrerBody) => api<{ message?: string; nouveau_bl?: { id: number; numero: string; quantite: number } | null }>(`/api/bl/${id}/livrer`, { method: 'POST', body: b }),
    onSuccess: () => refresh(qc),
  })
}

export type BLEditBody = { date_livraison: string; destinataire: string | null; adresse: string | null; notes: string | null; lignes: BLStockPayload['lignes'] }
export function useUpdateBLLignes(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: BLEditBody) => api(`/api/bl/${id}/lignes`, { method: 'PUT', body: b }), onSuccess: () => refresh(qc) })
}

export type LigneLivree = { id: number; quantite_livree: number; lots?: { lot_numero: string | null; quantite: number }[] }
export type StockLot = { lot_numero: string | null; quantite: number; unit_cost?: number; date_expiration?: string | null }
export type StockDisponible = { stocke: boolean; disponible: number; sans_lot?: number; lots: StockLot[] }
export const useStockDisponible = (produitId: number | null | undefined) =>
  useQuery({ queryKey: ['stock-disponible', produitId], enabled: produitId != null, staleTime: 0, queryFn: () => api<StockDisponible>('/api/bl/stock/disponible', { params: { produit_id: produitId } }),
    // Stock held without a lot number is an available pick too (shown as "Sans lot").
    select: (d) => (Number(d.sans_lot) > 0 && !d.lots.some((l) => l.lot_numero == null) ? { ...d, lots: [...d.lots, { lot_numero: null, quantite: Number(d.sans_lot) }] } : d) })
