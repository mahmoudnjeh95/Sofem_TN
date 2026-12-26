import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { reloadOnConflict, shownVersion } from '../../lib/version'
import { useServerList } from '../../components/data-table'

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
  /** Raised by the server on every save: sent back with an edit so a concurrent change is detected. */
  version?: number
}
export type DevisStatut = 'BROUILLON' | 'ENVOYE' | 'ACCEPTE' | 'REFUSE' | 'EXPIRE' | 'CONVERTI'
export const DEVIS_STATUTS: DevisStatut[] = ['BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'EXPIRE', 'CONVERTI']

/** Body of POST /api/devis (the server computes totals, FODEC, TVA and timbre itself). */
export type DevisPayload = {
  client_id: number | null; client_nom: string | null; date_devis: string; date_validite: string; notes: string
  lignes: { produit_id: number | null; designation: string; quantite: number; prix_unitaire_ht: number; nouveau_produit?: boolean }[]
}

export const useDevisList = () => useQuery({ queryKey: ['devis'], queryFn: () => api<Devis[]>('/api/devis') })
const DEVIS_SORTABLE = ['numero', 'client', 'date', 'validite', 'ht', 'ttc', 'statut']
/** One server-side page of quotes (search / status / sort / paging done by the API). */
export const useDevisPage = (statut?: string | null) => useServerList<Devis>('devis', '/api/devis', 'devis', { sortable: DEVIS_SORTABLE, initialFacets: statut ? { statut } : undefined })
export const useDevis = (id: number) => useQuery({ queryKey: ['devis', id], queryFn: () => api<Devis>(`/api/devis/${id}`), enabled: Number.isFinite(id) })

export function useCreateDevis() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: DevisPayload) => api<{ id: number; numero: string }>('/api/devis', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devis'] }),
  })
}
/** `version`: the one the form was loaded with (pinned by the form, never re-read from the cache). */
export function useUpdateDevis(id: number, version?: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: DevisPayload) => api<{ id: number; numero: string }>(`/api/devis/${id}`, { method: 'PUT', body, ifMatch: version }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devis'] }),
  })
}
export function useDevisStatut(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (statut: DevisStatut) => api(`/api/devis/${id}/statut`, { method: 'PUT', body: { statut }, ifMatch: shownVersion(qc, ['devis', id]) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devis'] }),
    onError: reloadOnConflict(qc, ['devis', id]),
  })
}
/** Name the customer of a quote saved without one (any status): a customer record, or a prospect's name. */
export function useSetDevisClient(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { client_id: number } | { client_nom: string }) => api(`/api/devis/${id}/client`, { method: 'PUT', body, ifMatch: shownVersion(qc, ['devis', id]) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devis'] }),
    onError: reloadOnConflict(qc, ['devis', id]),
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

/** Credit position of a customer (limit, outstanding). Silent when the role may not read it. */
export type ClientSituation = { plafond_credit: number | null; encours: { total: number }; depasse: boolean }
export const useClientSituation = (clientId: number | null) =>
  useQuery({ queryKey: ['client-situation', clientId], queryFn: () => api<ClientSituation>(`/api/clients/${clientId}/situation`), enabled: clientId != null, retry: false, staleTime: 30_000 })

/** The part of the credit check the forms show: nothing when no limit is set or the document stays under it. */
export function creditWarning(s: ClientSituation | undefined, docTotal: number): { encours: number; plafond: number; apres: number } | null {
  if (!s || s.plafond_credit == null || !(Number(s.plafond_credit) > 0)) return null
  const encours = Number(s.encours?.total) || 0
  const plafond = Number(s.plafond_credit)
  const apres = encours + (Number(docTotal) || 0)
  return apres > plafond + 0.0005 ? { encours, plafond, apres } : null
}

/** Convert an accepted quote straight from the list (items typed as new products stay pending on the order). */
export function useConvertDevisRow() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api<{ id: number; numero: string }>(`/api/devis/${id}/convert`, { method: 'POST', body: {} }),
    onSuccess: () => { for (const k of ['devis', 'commandes', 'produits', 'document-chain']) qc.invalidateQueries({ queryKey: [k] }) },
  })
}
/** Same status change as the detail page, for several quotes at once (one request each). */
export function useDevisStatutRow() {
  const qc = useQueryClient()
  return useMutation({
    // `version`: the one in the list row the user selected (undefined = no check)
    mutationFn: ({ id, statut, version }: { id: number; statut: DevisStatut; version?: number }) => api(`/api/devis/${id}/statut`, { method: 'PUT', body: { statut }, ifMatch: version }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['devis'] }),
  })
}
