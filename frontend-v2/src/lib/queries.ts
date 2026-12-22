import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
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
  tva_defaut?: number | null
  /** Invoice template (Paramètres › Modèles de facture); null = the default one. */
  modele_facture_id?: number | null
}
export type Produit = {
  id: number; code?: string; nom: string; unite?: string | null; prix_vente_ht?: number | null
  famille?: string | null; taux_tva?: number | null; soumis_fodec?: boolean | null
  materiau_id?: number | null; est_service?: boolean | null
}

export const useClients = (opts: { showInactive?: boolean } = {}) =>
  useQuery({
    queryKey: ['clients', !!opts.showInactive],
    queryFn: () => api<Client[]>('/api/clients', { params: { show_inactive: opts.showInactive ? true : undefined } }),
  })

/** Customers for a picker (id, code, name, payment alert): readable by production roles too. */
export type ClientChoice = { id: number; code?: string; nom: string; alerte_paiement?: boolean | null; alerte_paiement_motif?: string | null }
export const useClientChoices = () => useQuery({ queryKey: ['clients', 'choix'], queryFn: () => api<ClientChoice[]>('/api/clients/choix') })

export const useProduits = () => useQuery({ queryKey: ['produits'], queryFn: () => api<Produit[]>('/api/produits') })

export type ModeleDocument = { id: number; nom: string; par_defaut: boolean; parametres: Record<string, string>; mise_en_page: unknown; nb_clients?: number }
export const useModelesDocument = (enabled = true) =>
  useQuery({ queryKey: ['modeles-document'], queryFn: () => api<ModeleDocument[]>('/api/modeles-document'), enabled, staleTime: 60_000 })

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
export const useFournisseurs = (enabled = true) => useQuery({ queryKey: ['fournisseurs'], enabled, queryFn: () => api<Fournisseur[]>('/api/fournisseurs') })

export type Materiau = {
  id: number; code?: string; nom: string; unite?: string | null; stock_actuel?: number | null; stock_minimum?: number | null
  prix_unitaire?: number | null; prix_wac?: number | null; fournisseur?: string | null; actif?: boolean | null; categorie?: string | null
}
export const useMateriaux = () => useQuery({ queryKey: ['materiaux'], queryFn: () => api<Materiau[]>('/api/materiaux') })

export type OFLite = { id: number; numero: string; statut?: string; produit_nom?: string | null; client_nom?: string | null; quantite?: number }
export const useOrdres = () => useQuery({ queryKey: ['of', 'lookup'], queryFn: () => api<OFLite[]>('/api/of?limit=500') })

/**
 * Mutation for quick toggles (status, active flag, favourite…): the cached list/record is patched
 * immediately by `apply`, rolled back if the request fails, and re-fetched once it settles.
 * `apply` must be pure and return a new value. Several keys may be patched (e.g. list + detail).
 */
export function useOptimisticMutation<TVars, TResult = unknown>({ mutationFn, targets, onError, onSuccess }: {
  mutationFn: (vars: TVars) => Promise<TResult>
  targets: { queryKey: QueryKey; apply: (current: any, vars: TVars) => unknown }[]
  onError?: (e: Error, vars: TVars) => void
  onSuccess?: (result: TResult, vars: TVars) => void
}) {
  const qc = useQueryClient()
  return useMutation<TResult, Error, TVars, { snaps: [QueryKey, unknown][] }>({
    mutationFn,
    onSuccess: (r, vars) => onSuccess?.(r, vars),
    onMutate: async (vars) => {
      await Promise.all(targets.map((t) => qc.cancelQueries({ queryKey: t.queryKey })))
      const snaps: [QueryKey, unknown][] = []
      for (const t of targets) {
        for (const [key, data] of qc.getQueriesData({ queryKey: t.queryKey })) {
          if (data === undefined) continue
          snaps.push([key, data])
          qc.setQueryData(key, t.apply(data, vars))
        }
      }
      return { snaps }
    },
    onError: (e, vars, ctx) => {
      ctx?.snaps.forEach(([key, data]) => qc.setQueryData(key, data))
      onError?.(e, vars)
    },
    onSettled: () => { targets.forEach((t) => void qc.invalidateQueries({ queryKey: t.queryKey })) },
  })
}
