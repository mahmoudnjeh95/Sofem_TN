import { useQuery } from '@tanstack/react-query'
import { api, getSession } from '../../../lib/api'
import type { Option } from '../../../components/smart-select'

export const MODES = ['VIREMENT', 'ESPECES', 'CHEQUE'] as const
/** Employee records moved to Personnel › Employés (/people/employees). */
export const TABS = ['salaires', 'avances', 'documents', 'virements', 'attestations', 'cnss'] as const
/** Payslip languages (P1.3): French, or French with the Arabic labels. */
export const LANGS = ['FR', 'FR_AR'] as const
export const TYPES_PIECE = ['CIN', 'PASSEPORT', 'CARTE_SEJOUR'] as const
export const SITUATIONS = ['CELIBATAIRE', 'MARIE', 'DIVORCE', 'VEUF'] as const
export const TYPES_CONTRAT = ['CDI', 'CDD', 'CIVP', 'KARAMA', 'APPRENTISSAGE', 'STAGIAIRE', 'AUTRE'] as const
export const TYPES_ATTESTATION = ['ATTESTATION_TRAVAIL', 'ATTESTATION_SALAIRE', 'CERTIFICAT_TRAVAIL'] as const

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
  // P1.1 master data
  type_piece?: string | null; numero_piece?: string | null; nationalite?: string | null; date_naissance?: string | null; lieu_naissance?: string | null
  sexe?: string | null; adresse?: string | null; ville?: string | null; code_postal?: string | null; situation_familiale?: string | null
  parents_a_charge?: number | null; categorie?: string | null; echelon?: string | null; qualification?: string | null
  convention_collective?: string | null; centre_cout?: string | null; departement?: string | null; banque?: string | null; banque_id?: number | null
  date_sortie?: string | null; motif_sortie?: string | null; type_contrat?: string | null; date_fin_contrat?: string | null
  enfants?: Enfant[] | null
}
export type Enfant = { prenom: string; date_naissance?: string | null; etudiant_non_boursier?: boolean; handicape?: boolean; a_charge?: boolean; date_fin_charge?: string | null }
export type OrdreVirement = {
  id: number; numero: string; periode: string; compte_id: number; date_execution: string; total: number; nb: number
  statut: 'PREPARE' | 'ENVOYE' | 'EXECUTE' | 'ANNULE'; format_fichier?: string | null; mouvement_groupe?: boolean | null; created_at?: string
}
export type Rejet = { salaire_id: number; numero: string; nom: string; motif: string; code?: string; ecarts?: Record<string, [number, number]> }
export type Attestation = { id: number; numero: string; type: string; employe_id: number; employe_nom?: string | null; date_emission: string; annulee: boolean }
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
export const useOrdres = (periode: string) => useQuery({ queryKey: ['paie', 'virements', periode], queryFn: () => api<{ ordres: OrdreVirement[] }>('/api/paie/virements', { params: { periode } }) })
export const useAttestations = () => useQuery({ queryKey: ['paie', 'attestations'], queryFn: () => api<{ attestations: Attestation[] }>('/api/paie/attestations') })

export const isChief = () => ['ADMIN', 'MANAGER'].includes(getSession()?.role ?? '')

export type Banque = { id: number; code: string; nom: string; bic?: string | null; code_rib?: string | null; format_virement: string; actif: boolean; a_confirmer: boolean }
/** Paramètres financiers › Banques: the list behind every bank drop-down (user decision 2). */
export const useBanques = () => useQuery({ queryKey: ['banques'], queryFn: () => api<{ banques: Banque[]; formats: { code: string; libelle: string }[] }>('/api/parametres-financiers/banques'), staleTime: 60_000 })
/** The bank a Tunisian RIB belongs to: its first two digits. */
export const bankOfRib = (rib: string, banques: Banque[]) => { const d = rib.replace(/\D/g, ''); return d.length >= 2 ? banques.find((b) => b.actif && b.code_rib === d.slice(0, 2)) ?? null : null }
