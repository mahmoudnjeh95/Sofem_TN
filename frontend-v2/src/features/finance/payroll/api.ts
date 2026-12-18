import { useQuery } from '@tanstack/react-query'
import { api, getSession } from '../../../lib/api'
import type { Option } from '../../../components/smart-select'

export const MODES = ['VIREMENT', 'ESPECES', 'CHEQUE'] as const
/** Employee records moved to Personnel › Employés (/people/employees). */
export const TABS = ['salaires', 'avances'] as const

export type Salaire = {
  id: number; numero: string; employe_id: number; periode: string; statut: string
  salaire_base: number; heures_sup: number; primes: number; indemnites: number; absences: number; irpp: number; autres_retenues: number; avances: number
  brut: number; cnss_salarie: number; net_a_payer: number; cnss_patronal: number
  css?: number; irpp_manuel?: boolean; accident_travail?: number; tfp?: number; foprolos?: number; chef_famille?: boolean; nb_enfants?: number
  mode_paiement?: string | null; compte_id?: number | null; compte_nom?: string | null; date_paiement?: string | null; reference?: string | null
  matricule: string; employe_nom: string; poste?: string | null; rib?: string | null; avances_disponibles: number; notes?: string | null
  hs_heures?: number; taux_horaire?: number; hs_majoration?: number; perte_emploi_salarie?: number; perte_emploi_patronal?: number
  parametres?: Record<string, unknown> | null; alertes?: string[]; date_paiement_prevue?: string | null
}
export type Totaux = {
  brut: number; cnss_salarie: number; irpp: number; avances: number; net_a_payer: number; cnss_patronal: number; cout_total: number
  css?: number; accident_travail?: number; tfp?: number; foprolos?: number
}
export type Taux = {
  cnss_salarie: number; cnss_patronal: number; accident_travail?: number; tfp?: number; foprolos?: number; irpp_auto?: boolean
  irpp_frais_pro_taux?: number; irpp_frais_pro_plafond?: number; irpp_deduction_chef_famille?: number; irpp_deduction_enfant?: number; css_taux?: number
  perte_emploi_salarie?: number; perte_emploi_patronal?: number; parametres?: Record<string, unknown>; date_paiement_prevue?: string
}
export type SalairesResp = { periode: string; salaires: Salaire[]; totaux: Totaux; employes_sans_fiche: { id: number; nom: string }[]; taux: Taux }
export type Employe = {
  id: number; matricule: string; nom: string; prenom?: string | null; poste?: string | null; operateur_id?: number | null; operateur_nom?: string | null
  cin?: string | null; cnss?: string | null; date_embauche?: string | null; salaire_base: number; mode_paiement: string; rib?: string | null; actif: boolean; avances_en_cours: number
  chef_famille?: boolean; nb_enfants?: number; regime_horaire?: string | null; taux_temps_partiel?: number
}
export type Avance = {
  id: number; numero: string; employe_id: number; employe_nom: string; date_avance: string; montant: number; montant_deduit: number; reste: number
  statut: string; mode_paiement: string; compte_id?: number | null; notes?: string | null; deduite_sur?: string | null
}
export type Compte = { id: number; code: string; nom: string; type: 'CAISSE' | 'BANQUE'; actif: boolean }

export const useComptes = () => useQuery({ queryKey: ['tresorerie', 'comptes'], queryFn: () => api<{ comptes: Compte[] }>('/api/tresorerie/comptes') })
export const useEmployes = () => useQuery({ queryKey: ['paie', 'employes'], queryFn: () => api<Employe[]>('/api/paie/employes') })

/** Cash accounts go with ESPECES, bank accounts with transfer / cheque (backend rule). */
export const accountOptions = (comptes: Compte[] | undefined, mode: string): Option[] =>
  (comptes ?? []).filter((c) => c.actif && (c.type === 'CAISSE') === (mode === 'ESPECES')).map((c) => ({ value: c.id, label: `${c.code} · ${c.nom}` }))

/** ADMIN / MANAGER (validate, cancel, employees). FINANCE can prepare, edit, pay and record advances. */
export const isChief = () => ['ADMIN', 'MANAGER'].includes(getSession()?.role ?? '')
