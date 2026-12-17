import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'

export type DevisLigne = {
  id?: number; produit_id: number | null; designation: string; quantite: number; prix_unitaire_ht: number; montant_ht?: number
  /** Typed as a new product: created in the catalogue once the customer orders. */
  nouveau_produit?: boolean; produit_code?: string | null; produit_a_completer?: boolean
  /** The line's own VAT rate (saved with the document). */
  taux_tva?: number | null
}

/** "7 % · 13 % · 19 %" when the lines mix VAT rates, else the single rate. */
export function vatRatesLabel(lignes: { taux_tva?: number | null }[] | undefined, header: number): string {
  const rates = [...new Set((lignes ?? []).map((l) => l.taux_tva).filter((r): r is number => r != null).map(Number))].sort((a, b) => a - b)
  return (rates.length ? rates : [Number(header)]).map((r) => `${String(r).replace('.', ',')} %`).join(' · ')
}
/** A catalogue product created (or found) from a sales line when the order was confirmed. */
export type ProduitCree = { id: number; code?: string | null; nom: string; ligne_id: number; a_completer: boolean; existant?: boolean }
export type Devis = {
  id: number; numero: string; client_id: number | null; client_nom?: string | null; client_name?: string
  date_devis: string; date_validite?: string | null; montant_ht: number; montant_fodec: number; taux_tva: number
  montant_tva: number; timbre: number; montant_ttc: number; statut: string; notes?: string | null; lignes?: DevisLigne[]
  /** Sales order created from this quote, if any. */
  commande_id?: number | null; commande_numero?: string | null
}
export type DevisStatut = 'BROUILLON' | 'ENVOYE' | 'ACCEPTE' | 'REFUSE' | 'EXPIRE' | 'CONVERTI'
export const DEVIS_STATUTS: DevisStatut[] = ['BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'EXPIRE', 'CONVERTI']

/** Body of POST /api/devis (the server computes totals, FODEC, TVA and timbre itself). */
export type DevisPayload = {
  client_id: number | null; client_nom: string | null; date_devis: string; date_validite: string; notes: string
  lignes: { produit_id: number | null; designation: string; quantite: number; prix_unitaire_ht: number; nouveau_produit?: boolean }[]
}

export const useDevisList = () => useQuery({ queryKey: ['devis'], queryFn: () => api<Devis[]>('/api/devis') })
export const useDevis = (id: number) => useQuery({ queryKey: ['devis', id], queryFn: () => api<Devis>(`/api/devis/${id}`), enabled: Number.isFinite(id) })

export function useCreateDevis() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: DevisPayload) => api<{ id: number; numero: string }>('/api/devis', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devis'] }),
  })
}
export function useUpdateDevis(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: DevisPayload) => api<{ id: number; numero: string }>(`/api/devis/${id}`, { method: 'PUT', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devis'] }),
  })
}
export function useDevisStatut(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (statut: DevisStatut) => api(`/api/devis/${id}/statut`, { method: 'PUT', body: { statut } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devis'] }),
  })
}
export function useConvertDevis(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { nouveaux_produits?: unknown[] } | void) => api<{ id: number; numero: string; produits_crees?: ProduitCree[]; produits_en_attente?: number }>(`/api/devis/${id}/convert`, { method: 'POST', body: body ?? {} }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['devis'] }); qc.invalidateQueries({ queryKey: ['commandes'] }); qc.invalidateQueries({ queryKey: ['produits'] }); qc.invalidateQueries({ queryKey: ['document-chain'] }) },
  })
}
export function useDeleteDevis(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api(`/api/devis/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devis'] }),
  })
}
