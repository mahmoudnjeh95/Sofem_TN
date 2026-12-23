import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../../lib/api'

export type Retenue = { id: number; facture_id: number; client_id: number; taux: number; base: number; montant: number; numero_certificat?: string | null; date_certificat?: string | null; statut: string; notes?: string | null; facture_numero: string; date_facture?: string | null; client_nom?: string | null }
export type Abandon = { id: number; numero: string; facture_id: number; client_id: number; montant: number; motif: string; statut: string; facture_numero: string; client_nom?: string | null; created_at?: string | null }
export type Remboursement = { id: number; numero: string; client_id: number; avoir_id?: number | null; encaissement_id?: number | null; montant: number; methode: string; date_remboursement: string; reference?: string | null; notes?: string | null; statut: string; client_nom?: string | null; avoir_numero?: string | null; encaissement_numero?: string | null }
export type OpenFacture = { id: number; numero: string; client_id: number; client_name?: string | null; statut: string; montant_ttc: number; montant_paye: number; timbre: number; reste_a_payer: number; date_facture?: string }
export type AvoirLite = { id: number; numero: string; client_id: number; statut: string; disponible: number; motif?: string }
export type AvanceLite = { id: number; numero: string; client_id: number; statut: string; montant_avance: number; methode?: string; date_paiement?: string }
export type Compte = { id: number; nom: string; type: string; actif: boolean; par_defaut?: boolean }

export const useRetenues = () => useQuery({ queryKey: ['retenues'], queryFn: () => api<Retenue[]>('/api/retenues') })
export const useAbandons = () => useQuery({ queryKey: ['abandons'], queryFn: () => api<Abandon[]>('/api/abandons') })
export const useRemboursements = () => useQuery({ queryKey: ['remboursements'], queryFn: () => api<Remboursement[]>('/api/remboursements') })
export const useOpenFactures = (enabled: boolean) =>
  useQuery({ queryKey: ['factures', 'open-lite'], queryFn: () => api<OpenFacture[]>('/api/factures', { params: { open: true } }), enabled })
export const useClientAvoirs = (clientId: number | null) =>
  useQuery({ queryKey: ['avoirs', 'client', clientId], queryFn: () => api<AvoirLite[]>('/api/avoirs', { params: { client_id: clientId } }), enabled: clientId != null })
export const useClientAvances = (clientId: number | null) =>
  useQuery({ queryKey: ['encaissements', 'avances', clientId], queryFn: () => api<AvanceLite[]>('/api/encaissements', { params: { client_id: clientId, avances_only: true } }), enabled: clientId != null })
export const useComptes = (enabled: boolean) =>
  useQuery({ queryKey: ['comptes'], queryFn: () => api<{ comptes: Compte[] }>('/api/tresorerie/comptes'), enabled })

const KEYS = ['retenues', 'abandons', 'remboursements', 'factures', 'factures-stats', 'creances', 'avoirs', 'encaissements', 'commandes', 'venc-open', 'acct', 'comptes', 'client-situation']
function useRefresh() {
  const qc = useQueryClient()
  return () => { for (const k of KEYS) qc.invalidateQueries({ queryKey: [k] }) }
}

export type RetenueBody = { facture_id: number; taux: number; montant: number; numero_certificat?: string; date_certificat?: string; notes?: string }
export type CertBody = { numero_certificat?: string; date_certificat?: string; montant?: number; notes?: string }
export type AbandonBody = { montant: number; motif: string }
export type RembBody = { client_id: number; avoir_id?: number; encaissement_id?: number; montant: number; methode: string; date_remboursement: string; reference?: string; notes?: string; compte_id?: number }

export function useCreateRetenue() {
  const r = useRefresh()
  return useMutation({ mutationFn: (b: RetenueBody) => api<{ id: number; statut: string }>('/api/retenues', { method: 'POST', body: b }), onSuccess: r })
}
export function useUpdateRetenue(id: number) {
  const r = useRefresh()
  return useMutation({ mutationFn: (b: CertBody) => api(`/api/retenues/${id}`, { method: 'PUT', body: b }), onSuccess: r })
}
export function useCreateAbandon() {
  const r = useRefresh()
  return useMutation({ mutationFn: ({ factureId, ...b }: AbandonBody & { factureId: number }) => api<{ id: number; numero: string }>(`/api/factures/${factureId}/abandon`, { method: 'POST', body: b }), onSuccess: r })
}
export function useCreateRemb() {
  const r = useRefresh()
  return useMutation({ mutationFn: (b: RembBody) => api<{ id: number; numero: string }>('/api/remboursements', { method: 'POST', body: b }), onSuccess: r })
}
export function useCancel(path: string) {
  const r = useRefresh()
  return useMutation({ mutationFn: (motif: string) => api(path, { method: 'POST', body: { motif } }), onSuccess: r })
}
