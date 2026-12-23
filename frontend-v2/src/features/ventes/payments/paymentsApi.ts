import { api } from '../../../lib/api'
import { useQuery, type QueryClient } from '@tanstack/react-query'

export const METHODES = ['VIREMENT', 'CHEQUE', 'ESPECES', 'TRAITE']
export const FINANCE_ROLES = ['ADMIN', 'MANAGER', 'FINANCE']
/** A cheque or a bill is deposited on its due date: both payment forms ask for it. */
export const NEEDS_DUE_DATE = ['CHEQUE', 'TRAITE']
/** Everything a customer payment changes: balances, open invoices offered by the forms, plans, treasury, accounts. */
export const PAYMENT_KEYS = ['encaissements', 'factures', 'factures-stats', 'creances', 'commandes', 'venc-open', 'echeanciers', 'trs', 'acct', 'comptes', 'client-situation'] as const
export const refreshPayments = (qc: QueryClient) => { for (const k of PAYMENT_KEYS) void qc.invalidateQueries({ queryKey: [k] }) }
export const r3 = (n: number) => Math.round(n * 1000) / 1000

export type Avoir = {
  id: number; numero: string; facture_id: number; facture_numero?: string; client_id?: number | null; client_nom?: string | null
  date_avoir: string; motif?: string | null; montant_ht?: number; montant_ttc: number; statut: string
  montant_affecte: number; montant_rembourse: number; disponible: number; annule_motif?: string | null; actions?: string | null
}
export type AvoirDetail = Avoir & {
  lignes: { id: number; designation: string; quantite: number; prix_unitaire_ht: number; montant_ttc: number; action_stock?: string }[]
  affectations: { id: number; facture_id: number; facture_numero?: string; montant: number }[]
  remboursements: { id: number; montant: number; statut?: string; methode?: string }[]
}
export type OpenInvoice = { id: number; numero: string; date_facture?: string; date_echeance?: string | null; montant_ttc: number; montant_paye: number; reste: number; en_attente?: number | null; en_attente_numeros?: string | null }
export type Encaissement = {
  id: number; numero: string; methode: string; montant: number; devise?: string; client_id?: number | null; client_nom?: string | null
  date_paiement: string; date_echeance?: string | null; banque?: string | null; reference?: string | null; statut: string
  rapproche?: boolean; date_rapprochement?: string | null; notes?: string | null; montant_affecte: number; montant_avance: number
}
export type EncaissementDetail = Encaissement & {
  affectations: { id: number; facture_id: number; facture_numero?: string; montant_affecte: number }[]
  montant_rembourse: number
}
export type PlanLigne = {
  id?: number; rang?: number; date_echeance: string; montant: number; instrument: string; reference?: string | null; banque?: string | null
  statut?: string; notes?: string | null; encaissement_id?: number | null
}
export type Plan = {
  id: number; numero: string; client_id: number; client_nom?: string | null; client_nom_live?: string | null; montant_total: number
  nb_echeances: number; premiere_echeance?: string; periode_mois?: number; acompte?: number; statut: string; notes?: string | null
  montant_encaisse: number
}
export type PlanDetail = Plan & {
  lignes: (PlanLigne & { id: number; rang: number; statut: string })[]
  factures: { facture_id: number; numero?: string; montant_ttc: number; montant_paye: number; reste: number }[]
  montant_restant: number
}

export const useOpenInvoices = (clientId: number | null, base = '/api/encaissements') =>
  useQuery({
    queryKey: ['venc-open', base, clientId],
    enabled: !!clientId,
    queryFn: async () => {
      const r = await api<OpenInvoice[] | { factures: OpenInvoice[]; total_du: number }>(`${base}/open-invoices`, { params: { client_id: clientId } })
      return Array.isArray(r) ? { factures: r, total_du: r.reduce((s, x) => s + Number(x.reste), 0) } : r
    },
  })

export const roleOf = () => localStorage.getItem('role') ?? ''
