// Canned data for the Administration > Paramètres screen (imported by contrast-scan.mjs).
const row = (id, cle, valeur, type, groupe, valeur_parsed = valeur) => ({ id, cle, valeur, valeur_parsed, type, groupe, description: null })

export const SAMPLE = {
  '/api/settings': {
    'Informations Société': [
      row(1, 'societe_nom', 'SOFEM INDUSTRIES', 'string', 'Informations Société'),
      row(2, 'societe_adresse', '123 Rue de l’Industrie', 'string', 'Informations Société'),
      row(3, 'societe_ville', 'Sfax', 'string', 'Informations Société'),
      row(4, 'societe_email', 'contact@sofem-tn.com', 'string', 'Informations Société'),
      row(5, 'societe_mf', '000000000/A/M/000', 'string', 'Informations Société'),
    ],
    Fiscalité: [
      row(10, 'tva_pourcentage', '19', 'number', 'Fiscalité', 19),
      row(11, 'tva_rate', '19', 'number', 'Fiscalité', 19),
      row(12, 'fodec_rate', '1', 'number', 'Fiscalité', 1),
      row(13, 'timbre_montant', '1', 'number', 'Fiscalité', 1),
    ],
    Numerotation: [
      row(20, 'of_numero_format', 'OF-{YYYY}-{NNN}', 'text', 'Numerotation'),
      row(21, 'da_numero_format', 'DA-{YYYY}-{NNN}', 'text', 'Numerotation'),
      row(22, 'bc_numero_format', 'BC-{YYYY}-{NNN}', 'text', 'Numerotation'),
      row(23, 'fa_numero_format', 'FA-{YYYY}-{NNN}', 'text', 'Numerotation'),
      row(24, 'bl_numero_format', 'BL-{YYYY}-{NNN}', 'text', 'Numerotation'),
    ],
    Planification: [
      row(30, 'usine_heure_debut', '08:00', 'text', 'Planification'),
      row(31, 'usine_heure_fin', '17:00', 'text', 'Planification'),
      row(32, 'usine_nb_shifts', '1', 'number', 'Planification', 1),
      row(33, 'usine_jours_travail', '1,2,3,4,5', 'text', 'Planification'),
    ],
    Produits: [row(40, 'produit_code_mode', 'AUTO', 'select', 'Produits')],
    workflow: [
      row(50, 'bl_auto_creation', 'true', 'boolean', 'workflow', true),
      row(51, 'stock_deduction_auto', 'true', 'boolean', 'workflow', true),
      row(52, 'cq_avant_completed', 'false', 'boolean', 'workflow', false),
    ],
    Acces: [
      row(60, 'da_auto_approve_seuil', '0', 'number', 'Acces', 0),
      row(61, 'da_approve_role', 'MANAGER', 'select', 'Acces'),
    ],
    Finance: [
      row(70, 'delai_paiement_fournisseur_jours', '30', 'number', 'Finance', 30),
      row(71, 'seuil_approbation_charge', '500', 'number', 'Finance', 500),
      row(72, 'periode_cloturee_au', '2026-09-30', 'text', 'Finance'),
    ],
    Paie: [
      row(80, 'taux_cnss_salarie', '9.18', 'number', 'Paie', 9.18),
      row(81, 'taux_cnss_patronal', '16.57', 'number', 'Paie', 16.57),
    ],
  },
}

const click = (text) => async (p) => { await p.getByText(text, { exact: false }).first().click(); await p.waitForTimeout(400) }

export const STATES = [
  ['/admin/settings (unsaved changes)', async (p) => { await p.getByLabel('TVA (%)').first().fill('21'); await p.waitForTimeout(400) }],
  ['/admin/settings (save refused)', async (p) => { await p.getByLabel('TVA (%)').first().fill(''); await p.getByRole('button', { name: /^(Enregistrer|Save)$/ }).click(); await p.waitForTimeout(400) }],
  ['/admin/settings (product code picker)', click('Mode de codification produit')],
]
