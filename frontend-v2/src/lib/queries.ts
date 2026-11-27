import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { ratesFromSettings, type Rates } from './totals'

export type Client = {
  id: number; code?: string; nom: string; contact?: string | null; matricule_fiscal?: string | null
  adresse?: string | null; ville?: string | null; pays?: string | null; telephone?: string | null; email?: string | null
  mode_reglement?: string | null; delai_paiement_jours?: number | null; plafond_credit?: number | null
  soumis_retenue?: boolean | null; actif?: boolean; notes?: string | null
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
