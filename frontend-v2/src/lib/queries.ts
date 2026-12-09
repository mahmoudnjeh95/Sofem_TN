import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { ratesFromSettings, type Rates } from './totals'

export type Client = {
  id: number; code?: string; nom: string; contact?: string | null; matricule_fiscal?: string | null
  adresse?: string | null; ville?: string | null; pays?: string | null; telephone?: string | null; email?: string | null
  mode_reglement?: string | null; delai_paiement_jours?: number | null; plafond_credit?: number | null
  soumis_retenue?: boolean | null; actif?: boolean; notes?: string | null
  alerte_paiement?: boolean | null; alerte_paiement_motif?: string | null
  regime_tva?: string | null; attestation_numero?: string | null; attestation_date_fin?: string | null
  taux_retenue?: number | null; retenue_tva?: boolean | null; compte_comptable?: string | null
}
export type Produit = {
  id: number; code?: string; nom: string; unite?: string | null; prix_vente_ht?: number | null
  famille?: string | null; taux_tva?: number | null; soumis_fodec?: boolean | null
}

export const useClients = (opts: { showInactive?: boolean } = {}) =>
  useQuery({
    queryKey: ['clients', !!opts.showInactive],
    queryFn: () => api<Client[]>('/api/clients', { params: { show_inactive: opts.showInactive ? true : undefined } }),
  })

export const useProduits = () => useQuery({ queryKey: ['produits'], queryFn: () => api<Produit[]>('/api/produits') })

export const useSettingsFlat = () =>
  useQuery({ queryKey: ['settings-flat'], queryFn: () => api<Record<string, unknown>>('/api/settings/flat'), staleTime: 5 * 60_000 })

/** TVA / FODEC / timbre from settings; sensible defaults until loaded. */
export function useRates(): Rates {
  const { data } = useSettingsFlat()
  return ratesFromSettings(data)
}

export type Fournisseur = {
  id: number; code?: string; nom: string; contact?: string | null; telephone?: string | null; email?: string | null; adresse?: string | null
  ville?: string | null; matricule_fiscal?: string | null; statut?: string; mode_reglement?: string | null; delai_paiement_jours?: number | null
  tva_defaut?: number | null; soumis_retenue?: boolean | null; taux_retenue?: number | null; notes?: string | null
  nature_retenue?: string | null; compte_comptable?: string | null
}
export const useFournisseurs = () => useQuery({ queryKey: ['fournisseurs'], queryFn: () => api<Fournisseur[]>('/api/fournisseurs') })

export type Materiau = {
  id: number; code?: string; nom: string; unite?: string | null; stock_actuel?: number | null; stock_minimum?: number | null
  prix_unitaire?: number | null; prix_wac?: number | null; fournisseur?: string | null; actif?: boolean | null; categorie?: string | null
}
export const useMateriaux = () => useQuery({ queryKey: ['materiaux'], queryFn: () => api<Materiau[]>('/api/materiaux') })

/** Creates an article typed in a material picker (stock 0, unit "pcs"); resolves to its id. */
export function useCreateArticle() {
  const qc = useQueryClient()
  const m = useMutation({
    mutationFn: (nom: string) => api<{ id: number; code: string }>('/api/materiaux', { method: 'POST', body: { nom, unite: 'pcs', stock_actuel: 0 } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['materiaux'] }),
  })
  return { create: async (nom: string) => (await m.mutateAsync(nom.trim())).id, pending: m.isPending }
}

export type OFLite = { id: number; numero: string; statut?: string; produit_nom?: string | null; client_nom?: string | null; quantite?: number }
export const useOrdres = () => useQuery({ queryKey: ['of', 'lookup'], queryFn: () => api<OFLite[]>('/api/of?limit=500') })
