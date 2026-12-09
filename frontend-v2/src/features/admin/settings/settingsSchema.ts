// Known settings: how each key is edited (input kind, default when the server has no row, enumerations, section).
// Keys the server returns that are not listed here are still shown, typed from the server's `type`.

export type Kind = 'text' | 'email' | 'textarea' | 'number' | 'time' | 'boolean' | 'select'
export type FieldDef = {
  cle: string
  kind: Kind
  def?: string | number | boolean
  step?: string
  options?: string[]
  description?: boolean
}
export type SectionDef = { id: string; fields: FieldDef[] }

/** Managed by other pages (period closing), never edited here. */
export const HIDDEN_KEYS = ['periode_cloturee_au', 'da_approval_threshold']

export const SECTIONS: SectionDef[] = [
  { id: 'societe', fields: [
    { cle: 'societe_nom', kind: 'text' },
    { cle: 'societe_tagline', kind: 'text' },
    { cle: 'societe_adresse', kind: 'text' },
    { cle: 'societe_ville', kind: 'text' },
    { cle: 'societe_telephone', kind: 'text' },
    { cle: 'societe_email', kind: 'email' },
    { cle: 'societe_website', kind: 'text' },
    { cle: 'societe_mf', kind: 'text' },
    { cle: 'societe_rc', kind: 'text' },
  ] },
  { id: 'fiscalite', fields: [
    { cle: 'tva_rate', kind: 'number', def: 19, step: '0.1' },
    { cle: 'tva_pourcentage', kind: 'number', def: 19, step: '0.1', description: true },
    { cle: 'fodec_rate', kind: 'number', def: 1, step: '0.1' },
    { cle: 'timbre_montant', kind: 'number', def: 1, step: '0.001' },
    { cle: 'retenue_source_taux', kind: 'number', def: 1, step: '0.1' },
    { cle: 'retenue_source_seuil', kind: 'number', def: 1000, step: '0.001' },
    { cle: 'retenue_fournisseur_taux', kind: 'number', def: 1, step: '0.1' },
  ] },
  { id: 'finance', fields: [
    { cle: 'devise', kind: 'text', def: 'TND' },
    { cle: 'overhead_pct', kind: 'number', step: '0.1' },
    { cle: 'prix_horaire_defaut', kind: 'number', step: '0.001' },
    { cle: 'prix_piece_defaut', kind: 'number', step: '0.001' },
    { cle: 'plafond_especes_fournisseur', kind: 'number', def: 5000, step: '0.001' },
    { cle: 'delai_paiement_fournisseur_jours', kind: 'number', def: 30, step: '1' },
    { cle: 'seuil_approbation_charge', kind: 'number', def: 500, step: '0.001' },
  ] },
  { id: 'paie', fields: [
    { cle: 'taux_cnss_salarie', kind: 'number', def: 9.18, step: '0.01' },
    { cle: 'taux_cnss_patronal', kind: 'number', def: 16.57, step: '0.01' },
  ] },
  { id: 'numerotation', fields: [
    { cle: 'of_numero_format', kind: 'text', def: 'OF-{YYYY}-{NNN}' },
    { cle: 'da_numero_format', kind: 'text', def: 'DA-{YYYY}-{NNN}' },
    { cle: 'bc_numero_format', kind: 'text', def: 'BC-{YYYY}-{NNN}' },
    { cle: 'fa_numero_format', kind: 'text', def: 'FA-{YYYY}-{NNN}' },
    { cle: 'bl_numero_format', kind: 'text', def: 'BL-{YYYY}-{NNN}' },
  ] },
  { id: 'planification', fields: [
    { cle: 'usine_heure_debut', kind: 'time', def: '08:00' },
    { cle: 'usine_heure_fin', kind: 'time', def: '17:00' },
    { cle: 'usine_nb_shifts', kind: 'number', def: 1, step: '1' },
    { cle: 'usine_duree_pause_min', kind: 'number', def: 60, step: '1' },
    { cle: 'capacite_journaliere_h', kind: 'number', def: 8, step: '0.5' },
    { cle: 'usine_jours_travail', kind: 'text', def: '1,2,3,4,5', description: true },
  ] },
  { id: 'workflow', fields: [
    { cle: 'bl_auto_creation', kind: 'boolean', def: true },
    { cle: 'stock_deduction_auto', kind: 'boolean', def: true },
    { cle: 'cq_avant_completed', kind: 'boolean', def: false },
    { cle: 'cq_auto_creation', kind: 'boolean', def: false },
  ] },
  { id: 'alertes', fields: [
    { cle: 'stock_alerte_auto', kind: 'boolean', def: true },
    { cle: 'retard_alerte_jours', kind: 'number', def: 3, step: '1' },
    { cle: 'urgent_auto_jours', kind: 'number', def: 0, step: '1' },
  ] },
  { id: 'produits', fields: [
    { cle: 'produit_code_mode', kind: 'select', def: 'AUTO', options: ['AUTO', 'MANUAL'], description: true },
  ] },
  { id: 'acces', fields: [
    { cle: 'da_auto_approve_seuil', kind: 'number', def: 0, step: '0.001' },
    { cle: 'da_approve_role', kind: 'select', options: ['MANAGER', 'ADMIN'] },
    { cle: 'of_delete_role', kind: 'select', options: ['MANAGER', 'ADMIN'] },
    { cle: 'session_timeout_min', kind: 'number', step: '1' },
    { cle: 'pin_min_length', kind: 'number', step: '1' },
  ] },
  { id: 'pdf', fields: [
    { cle: 'pdf_rev', kind: 'text', def: '00' },
    { cle: 'pdf_pied_custom', kind: 'text' },
    { cle: 'pdf_entete_custom', kind: 'textarea' },
  ] },
  { id: 'sauvegarde', fields: [
    { cle: 'backup_local_path', kind: 'text', def: 'C:\\SOFEM_BACKUPS' },
  ] },
]

export const FIELD_BY_KEY = new Map(SECTIONS.flatMap((s) => s.fields.map((f) => [f.cle, f] as const)))
