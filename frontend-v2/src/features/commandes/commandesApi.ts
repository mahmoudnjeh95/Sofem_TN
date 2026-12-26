import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { reloadOnConflict, shownVersion } from '../../lib/version'
import { useServerList } from '../../components/data-table'
import type { ProduitCree } from '../devis/devisApi'

export type CommandeLigne = {
  id?: number; produit_id: number | null; designation: string; quantite: number; prix_unitaire_ht: number; montant_ht: number
  nouveau_produit?: boolean; produit_code?: string | null; produit_a_completer?: boolean; taux_tva?: number | null
}
export type Commande = {
  id: number; numero: string; devis_id?: number | null; devis_numero?: string | null; client_id: number | null; client_name?: string
  date_commande: string; date_livraison_prevue?: string | null; montant_ht: number; montant_fodec: number; taux_tva: number
  montant_tva: number; timbre: number; montant_ttc: number; statut: string; statut_global: string; statut_production: string
  statut_facturation: string; statut_paiement: string; montant_facture?: number; montant_paye_total?: number; notes?: string | null
  /** The customer's own purchase order number. */
  reference_client?: string | null
}
export type CommandeDetail = Commande & {
  lignes: CommandeLigne[]
  ordres_fabrication: { id: number; numero: string; statut: string; quantite: number; quantite_livree?: number; bl_numero?: string | null; bl_statut?: string | null; facture_numero?: string | null; facture_statut?: string | null }[]
  bons_livraison: { id: number; numero: string; statut: string; date_livraison?: string | null; montant_ttc?: number; facture_numero?: string | null }[]
  encaissements: { id: number; numero: string; methode?: string; montant: number; date_paiement?: string; statut?: string; montant_affecte?: number }[]
  restes: { id: number; produit_id?: number | null; service?: boolean; avec_of?: boolean; designation: string; quantite: number; livre: number; prevu: number; reste: number }[]
}
export const COMMANDE_STATUTS = ['CONFIRMEE', 'EN_PRODUCTION', 'PARTIELLEMENT_LIVREE', 'LIVREE', 'FACTUREE', 'PAYEE', 'ANNULEE']

/** The 500 most recent orders (a picker, not a report): the full list is read page by page by useCommandesPage. */
export const useCommandes = () => useQuery({ queryKey: ['commandes'], queryFn: () => api<Commande[]>('/api/commandes-client', { params: { limit: 500 } }) })
const COMMANDE_SORTABLE = ['numero', 'client', 'devis', 'date', 'livraison', 'ttc']
/** One server-side page of orders (search / status / sort / paging done by the API; the status facet matches the derived statuses server-side). */
export const useCommandesPage = () => useServerList<Commande>('commandes', '/api/commandes-client', 'commandes', { sortable: COMMANDE_SORTABLE })
export const useCommande = (id: number) => useQuery({ queryKey: ['commandes', id], queryFn: () => api<CommandeDetail>(`/api/commandes-client/${id}`), enabled: Number.isFinite(id) })

const inv = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ['commandes'] })

export function useLaunchProduction(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api<{ created: string[]; skipped: string[]; count: number }>(`/api/commandes-client/${id}/create-ofs`, { method: 'POST', body: {} }),
    onSuccess: () => inv(qc),
  })
}
export function useCommandeStatut(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: string | { statut: string; reason?: string }) => api(`/api/commandes-client/${id}/statut`, { method: 'PUT', body: typeof b === 'string' ? { statut: b } : b, ifMatch: shownVersion(qc, ['commandes', id]) }),
    onSuccess: () => inv(qc),
    onError: reloadOnConflict(qc, ['commandes', id]),
  })
}
export function useCommandeReference(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (reference_client: string) => api(`/api/commandes-client/${id}/reference-client`, { method: 'PUT', body: { reference_client } }), onSuccess: () => inv(qc) })
}
export function useDeleteCommande(id: number) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: () => api(`/api/commandes-client/${id}`, { method: 'DELETE' }), onSuccess: () => inv(qc) })
}

/** Body of POST /api/commandes-client: an order entered directly, without a quote. */
export type CommandePayload = {
  client_id: number | null; date_commande: string; date_livraison_prevue: string | null; notes: string; reference_client?: string
  lignes: { produit_id: number | null; designation: string; quantite: number; prix_unitaire_ht: number; nouveau_produit?: boolean }[]
}
/** What creating an order returns: the order, and the catalogue products made from its new articles. */
export type CommandeCreated = { id: number; numero: string; produits_crees?: ProduitCree[]; produits_en_attente?: number }

export function useCreateCommande() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CommandePayload) => api<CommandeCreated>('/api/commandes-client', { method: 'POST', body }),
    onSuccess: () => { inv(qc); qc.invalidateQueries({ queryKey: ['produits'] }) },
  })
}
/** Managers: add the order's new articles to the catalogue (those still pending). */
export function useCreateCommandeProducts(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api<{ produits_crees: ProduitCree[]; produits_en_attente: number }>(`/api/commandes-client/${id}/produits`, { method: 'POST', body: {} }),
    onSuccess: () => { inv(qc); qc.invalidateQueries({ queryKey: ['produits'] }) },
  })
}
