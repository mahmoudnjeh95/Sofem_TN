import { useQuery } from '@tanstack/react-query'
import { api } from '../../../lib/api'
import { PAYMENT_KEYS } from '../../ventes/payments/paymentsApi'

export type Flux = { date: string; type: 'ENTREE' | 'SORTIE'; numero: string; tiers: string; montant: number; statut?: string; mois?: string }
export type CashFlow = { summary: { total_entrees: number; total_sorties: number; solde_net: number; en_attente: number }; flux: Flux[] }
export type Dashboard = {
  cheques: { montant_a_soumettre?: number; montant_soumis?: number }
  lettres: { montant_a_soumettre?: number; montant_soumis?: number }
  pendants: { count?: number; montant?: number }
  jours_avant_soumission?: number
}
type Base = { id: number; numero: string; montant: number; devise: string; banque?: string | null; statut: string; date_recu: string; date_soumis?: string | null; date_encaisse?: string | null; reference_banque?: string | null; notes?: string | null; client_id?: number | null; facture_id?: number | null; date_echeance?: string | null
  /** Number of the open bank deposit holding it, if any. */
  remise_en_cours?: string | null }
export type Cheque = Base & { client_name?: string | null; account_number?: string | null }
export type Lettre = Base & { client_name?: string | null; fournisseur_name?: string | null; fournisseur_id?: number | null; order_numero?: string | null; destination_type?: string | null; destination_name?: string | null }
export type Espece = { id: number; numero: string; montant: number; devise: string; date_recu: string; client_nom?: string | null; facture_numero?: string | null; notes?: string | null }
export type Batch = { id: number; numero: string; date_soumis?: string | null; montant_total: number; devise: string; statut: string; reference_banque?: string | null; notes?: string | null; compte_id?: number | null }

export const INSTRUMENT_STATUSES = ['RECU', 'A_SOUMETTRE', 'SOUMIS', 'ENCAISSE', 'REFUSE', 'ANNULE']

export const useCashFlow = (days: string) => useQuery({ queryKey: ['trs', 'cashflow', days], queryFn: () => api<CashFlow>('/api/analytics/cashflow', { params: { periode: days } }) })
export const useDashboard = (enabled: boolean) => useQuery({ queryKey: ['trs', 'dashboard'], queryFn: () => api<Dashboard>('/api/tresorerie/dashboard'), enabled })
export const useCheques = (enabled: boolean) => useQuery({ queryKey: ['trs', 'cheques'], queryFn: () => api<Cheque[]>('/api/tresorerie/cheques'), enabled })
export const useLettres = (enabled: boolean) => useQuery({ queryKey: ['trs', 'lettres'], queryFn: () => api<Lettre[]>('/api/tresorerie/lettres-change'), enabled })
export const useEspeces = (enabled: boolean) => useQuery({ queryKey: ['trs', 'especes'], queryFn: () => api<Espece[]>('/api/tresorerie/especes'), enabled })
export const useBatches = (enabled: boolean) => useQuery({ queryKey: ['trs', 'batches'], queryFn: () => api<Batch[]>('/api/tresorerie/batches'), enabled })

/** Instruments change the dashboard, the batches and the cash flow, and mirror customer payments. */
export const TRS_KEYS = PAYMENT_KEYS
