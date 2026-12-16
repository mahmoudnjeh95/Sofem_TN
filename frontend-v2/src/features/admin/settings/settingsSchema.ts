// Known settings: how each key is edited (input kind, default when the server has no row, enumerations, section).
// Keys the server returns that are not listed here are still shown, typed from the server's `type`.

export type Kind = 'text' | 'email' | 'textarea' | 'number' | 'time' | 'boolean' | 'select' | 'color' | 'columns'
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
export const HIDDEN_KEYS = ['periode_cloturee_au', 'da_approval_threshold',
  // Not used by the app yet: shown again once a feature reads them.
  // Numbering is fixed (PREFIX-YYYY-NNN, continuous, legally required); there is no planning engine;
  // PIN login is retired (passwords); PDF headers carry the company block from "Société".
  'of_numero_format', 'da_numero_format', 'bc_numero_format', 'fa_numero_format', 'bl_numero_format',
  'usine_heure_debut', 'usine_heure_fin', 'usine_nb_shifts', 'usine_duree_pause_min', 'capacite_journaliere_h', 'usine_jours_travail',
  'pin_min_length', 'pdf_entete_custom',
  // Replaced by facture_colonnes.
  'facture_afficher_remise']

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
  { id: 'tej', fields: [
    { cle: 'tej_code_achats', kind: 'text', description: true },
    { cle: 'tej_code_honoraires', kind: 'text' },
    { cle: 'tej_code_loyers', kind: 'text' },
    { cle: 'tej_code_non_resident', kind: 'text' },
    { cle: 'tej_categorie_declarant', kind: 'select', def: 'PM', options: ['PM', 'PP'] },
    { cle: 'tej_acte_depot', kind: 'text', def: '0', description: true },
    { cle: 'tej_cnpc', kind: 'text', def: '0' },
    { cle: 'tej_p_charge', kind: 'text', def: '0' },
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
  { id: 'workflow', fields: [
    { cle: 'bl_auto_creation', kind: 'boolean', def: true },
    { cle: 'stock_deduction_auto', kind: 'boolean', def: true },
    { cle: 'stock_negatif_autorise', kind: 'boolean', def: true },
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
  ] },
  { id: 'pdf', fields: [
    { cle: 'pdf_couleur_principale', kind: 'color', def: '#D42B2B' },
    { cle: 'pdf_couleur_tableau', kind: 'color', def: '#111111' },
    { cle: 'pdf_afficher_logo', kind: 'boolean', def: true },
    { cle: 'facture_titre', kind: 'text', def: 'FACTURE' },
    { cle: 'facture_signature_libelle', kind: 'text', def: 'Signature & Cachet' },
    { cle: 'facture_rib', kind: 'text', description: true },
    { cle: 'facture_conditions', kind: 'textarea' },
    { cle: 'facture_mention_bas', kind: 'textarea' },
    { cle: 'facture_afficher_lettres', kind: 'boolean', def: true },
    { cle: 'facture_langue', kind: 'select', def: 'FR', options: ['FR', 'FR_AR'] },
    { cle: 'facture_colonnes', kind: 'columns', def: 'qte,unite,pu,remise,tva,total_ht', description: true },
    { cle: 'facture_afficher_bl', kind: 'boolean', def: true },
    { cle: 'facture_afficher_signature', kind: 'boolean', def: true },
    { cle: 'facture_afficher_qr_ttn', kind: 'boolean', def: true },
    { cle: 'pdf_pied_custom', kind: 'text' },
    { cle: 'pdf_rev', kind: 'text', def: '00' },
  ] },
  { id: 'sauvegarde', fields: [
    { cle: 'backup_local_path', kind: 'text', def: 'C:\\SOFEM_BACKUPS' },
  ] },
]

export const FIELD_BY_KEY = new Map(SECTIONS.flatMap((s) => s.fields.map((f) => [f.cle, f] as const)))

/** Columns of the invoice lines table (after the designation), in the order they can be chosen. */
export const INVOICE_COLUMNS = ['ref', 'qte', 'unite', 'pu', 'remise', 'tva', 'total_ht', 'total_ttc'] as const

const DEFAULT_COLUMNS = 'qte,unite,pu,remise,tva,total_ht'

/** Valid column keys of a facture_colonnes value, in order, without duplicates (the default when empty). */
export function parseColumns(v: string): string[] {
  const keys = v.split(',').map((k) => k.trim().toLowerCase()).filter((k) => (INVOICE_COLUMNS as readonly string[]).includes(k))
  const uniq = [...new Set(keys)]
  return uniq.length ? uniq : DEFAULT_COLUMNS.split(',')
}
