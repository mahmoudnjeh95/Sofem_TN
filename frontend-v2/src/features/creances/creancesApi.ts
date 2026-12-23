import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Retenue } from '../ventes/adjustments/adjustApi'
import { refreshPayments } from '../ventes/payments/paymentsApi'

export type CreanceRow = {
  client_id: number; client_nom: string; nb_factures: number; total_facture: number; total_paye: number; total_du: number
  non_echu: number; j_1_30: number; j_31_60: number; j_61_90: number; j_90_plus: number
  niveau_relance: number; derniere_relance_niveau?: number | null; derniere_relance_date?: string | null
  /** Latest payment promise of the customer (date + note). */
  promesse_date?: string | null; promesse_note?: string | null
}
export type CreanceSummary = { clients: CreanceRow[]; totals: Omit<CreanceRow, 'client_id' | 'client_nom' | 'nb_factures' | 'niveau_relance'> & { nb_clients: number } }
export type OpenInvoice = { id: number; numero: string; date_facture: string; date_echeance?: string | null; montant_ttc: number; montant_paye: number; reste: number; statut: string; jours_retard: number; en_attente?: number | null; en_attente_numeros?: string | null }
export type ClientCreances = {
  client: { id: number; nom: string; email?: string | null }; factures: OpenInvoice[]
  paiements: { id: number; source: string; type: string; numero: string; montant: number; date_paiement: string; statut: string }[]
  relances: { id: number; niveau: number; canal: string; montant_du?: number; notes?: string | null; date_relance: string; facture_numero?: string | null }[]
  promesses?: { id: number; date_promesse: string; montant?: number | null; note?: string | null }[]
  retenues?: Retenue[]
}
export type PaymentBody = {
  methode: string; montant: number; devise: string; client_id: number; date_paiement: string; date_echeance?: string; banque: string | null; reference: string | null; notes: string | null; confirmer_doublon?: boolean
  affectations: { facture_id: number; montant_affecte: number }[]
}
export type ReminderBody = { client_id: number; niveau: number; canal: string; montant_du: number; notes: string | null }

export const useCreancesSummary = () => useQuery({ queryKey: ['creances', 'summary'], queryFn: () => api<CreanceSummary>('/api/creances/summary') })
export const useClientCreances = (id: number | null) =>
  useQuery({ queryKey: ['creances', 'client', id], queryFn: () => api<ClientCreances>(`/api/creances/client/${id}`), enabled: id != null })

const refresh = (qc: ReturnType<typeof useQueryClient>) => { for (const k of ['creances', 'factures', 'factures-stats', 'encaissements', 'commandes']) qc.invalidateQueries({ queryKey: [k] }) }
export function useRecordPayment() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: PaymentBody) => api<{ id: number; numero: string }>('/api/encaissements', { method: 'POST', body: b }), onSuccess: () => refreshPayments(qc) })
}
export function useRecordReminder() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: ReminderBody) => api('/api/creances/relance', { method: 'POST', body: b }), onSuccess: () => refresh(qc) })
}

export type ReminderEmailBody = { client_id: number; niveau: number; to: string; subject: string; message: string; montant_du: number }
export function useEmailReminder() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: ReminderEmailBody) => api('/api/creances/relance/email', { method: 'POST', body: b }), onSuccess: () => refresh(qc) })
}

export type PromiseBody = { client_id: number; date_promesse: string; montant: number | null; note: string | null }
export function useRecordPromise() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: PromiseBody) => api('/api/creances/promesse', { method: 'POST', body: b }), onSuccess: () => qc.invalidateQueries({ queryKey: ['creances'] }) })
}
