import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../../lib/api'

// Role sets mirror backend/routes/charges.py (ENTRY_ROLES, PAY_ROLES, CHIEF) and the machines/comptes routers.
export const ENTRY_ROLES = ['ADMIN', 'MANAGER', 'FINANCE', 'SUPERVISOR', 'CHEF_ATELIER', 'WAREHOUSE_MANAGER']
export const PAY_ROLES = ['ADMIN', 'MANAGER', 'FINANCE']
export const CHIEF_ROLES = ['ADMIN', 'MANAGER']
export const MACHINE_ROLES = ['ADMIN', 'MANAGER', 'CHEF_ATELIER', 'WAREHOUSE_MANAGER']

export const MODES = ['ESPECES', 'VIREMENT', 'CHEQUE'] as const
export type Mode = (typeof MODES)[number]
export const TVA_RATES = [0, 7, 13, 19]

export type Statut = 'BROUILLON' | 'A_APPROUVER' | 'APPROUVEE' | 'PAYEE' | 'REJETEE' | 'ANNULEE'

export type Charge = {
  id: number; numero: string; date_charge: string; categorie_id: number; categorie_nom: string; categorie_code?: string
  fournisseur_id?: number | null; fournisseur_nom?: string | null; libelle: string; numero_piece?: string | null
  montant_ht: number; taux_tva: number; montant_tva: number; timbre: number; montant_ttc: number
  of_id?: number | null; of_numero?: string | null; machine_id?: number | null; machine_nom?: string | null
  statut: Statut; date_echeance?: string | null; mode_paiement?: Mode | null; compte_id?: number | null; compte_nom?: string | null
  date_paiement?: string | null; reference_paiement?: string | null; motif_rejet?: string | null; periode?: string | null
  a_justificatif?: boolean; justificatif_nom?: string | null; created_at?: string | null
  /** Withholding made when paying (fees, rents, services): the supplier got TTC − RS. */
  retenue_nature?: string | null; retenue_taux?: number | null; retenue_montant?: number | null; retenue_certificat?: string | null; net_a_payer?: number | null
}
export type ChargesResponse = { charges: Charge[]; total_engage: number; total_paye: number; a_approuver: number; seuil_approbation: number }
export type Categorie = { id: number; code: string; nom: string; compte_comptable?: string | null; tva_deductible: boolean; actif: boolean }
export type Compte = { id: number; code?: string; nom: string; type: 'CAISSE' | 'BANQUE'; actif: boolean }
export type Machine = { id: number; code: string; nom: string; statut: string }

export const EXP = ['exp'] as const

export const useCharges = () => useQuery({ queryKey: [...EXP, 'charges'], queryFn: () => api<ChargesResponse>('/api/charges') })
export const useCategories = (enabled = true) =>
  useQuery({ queryKey: [...EXP, 'categories'], queryFn: () => api<Categorie[]>('/api/charges/categories'), enabled })
export const useComptes = (enabled: boolean) =>
  useQuery({ queryKey: [...EXP, 'comptes'], queryFn: async () => (await api<{ comptes: Compte[] }>('/api/tresorerie/comptes')).comptes, enabled })
export const useMachines = (enabled: boolean) =>
  useQuery({ queryKey: [...EXP, 'machines'], queryFn: () => api<Machine[]>('/api/machines'), enabled })

/** Create an expense. Invalidates the whole expenses cache on success. */
export function useCreateExpense() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Charge>('/api/charges', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXP }),
  })
}

/** Workflow transitions: soumettre, decision, payer, annuler. */
export function useExpenseAction() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body?: Record<string, unknown> }) => api<Charge>(path, { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXP }),
  })
}

/** Read a file as base64 (no data: prefix), for the justificatif field. */
export function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

/** TTC from HT, rate and stamp, rounded to millimes (3 decimals) like the backend. */
export const ttcOf = (ht: number, rate: number, timbre: number) => Math.round((ht * (1 + rate / 100) + timbre) * 1000) / 1000

// ── Recurring charges (rent, insurance, leasing…) ──
export const PERIODICITES = [1, 2, 3, 4, 6, 12] as const
export type Recurrente = {
  id: number; libelle: string; categorie_id: number; categorie_nom: string; fournisseur_nom?: string | null
  montant_ht: number; taux_tva: number; timbre: number; montant_ttc: number; jour_echeance: number
  periodicite: number; mois_debut?: string | null; mois_fin?: string | null; actif: boolean
  prochaine_periode?: string | null; derniere_periode?: string | null
}
export const useRecurrentes = (enabled = true) =>
  useQuery({ queryKey: [...EXP, 'recurrentes'], queryFn: () => api<Recurrente[]>('/api/charges/recurrentes/liste'), enabled })

/** Create (no id) or update a recurring charge; delete with `remove`. */
export function useSaveRecurrente() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body, remove }: { id?: number; body?: Record<string, unknown>; remove?: boolean }) =>
      remove ? api(`/api/charges/recurrentes/${id}`, { method: 'DELETE' })
        : id ? api(`/api/charges/recurrentes/${id}`, { method: 'PUT', body })
          : api('/api/charges/recurrentes', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXP }),
  })
}

/** Generate the month's expenses from the recurring charges due that month. */
export function useGenererRecurrentes() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (mois: string) => api<{ creees: string[] }>('/api/charges/recurrentes/generer', { method: 'POST', body: { mois } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXP }),
  })
}
