// Canned data for the Charges (expenses) screen. Paths already defined elsewhere (/api/tresorerie/comptes in pay.mjs,
// /api/machines and /api/of in scan-sample-production.mjs) are not redefined here.
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

const CATS = [
  { id: 1, code: 'TRANSPORT', nom: 'Transport', compte_comptable: '6110', tva_deductible: true, actif: true },
  { id: 2, code: 'SOUS_TRAIT', nom: 'Sous-traitance', compte_comptable: '6120', tva_deductible: true, actif: true },
  { id: 3, code: 'ENERGIE', nom: 'Énergie', compte_comptable: '6060', tva_deductible: true, actif: true },
]
const CHARGES = [
  { id: 1, numero: 'DEP-2026-0001', date_charge: day(-18), categorie_id: 3, categorie_nom: 'Énergie', fournisseur_nom: 'STEG', libelle: 'Facture STEG octobre', numero_piece: 'ST-4471', montant_ht: 420, taux_tva: 7, montant_tva: 29.4, timbre: 0, montant_ttc: 449.4, statut: 'PAYEE', date_echeance: day(-10), mode_paiement: 'VIREMENT', compte_id: 2, compte_nom: 'BIAT Sfax', date_paiement: day(-10), reference_paiement: 'V-2201', a_justificatif: true, justificatif_nom: 'steg.pdf' },
  { id: 2, numero: 'DEP-2026-0002', date_charge: day(-6), categorie_id: 2, categorie_nom: 'Sous-traitance', fournisseur_nom: 'Thermo Tunis', libelle: 'Traitement thermique lot 7', numero_piece: 'TT-118', montant_ht: 800, taux_tva: 19, montant_tva: 152, timbre: 1, montant_ttc: 953, of_id: 7, of_numero: 'OF-0007', statut: 'A_APPROUVER', date_echeance: day(4), a_justificatif: false },
  { id: 3, numero: 'DEP-2026-0003', date_charge: day(-2), categorie_id: 1, categorie_nom: 'Transport', fournisseur_nom: 'Transport Sahel', libelle: 'Livraison acier Sfax', montant_ht: 180, taux_tva: 19, montant_tva: 34.2, timbre: 0, montant_ttc: 214.2, machine_id: 1, machine_nom: 'Tour CNC', statut: 'APPROUVEE', date_echeance: day(12), a_justificatif: false },
  { id: 4, numero: 'DEP-2026-0004', date_charge: day(-1), categorie_id: 1, categorie_nom: 'Transport', libelle: 'Péage autoroute', montant_ht: 5, taux_tva: 0, montant_tva: 0, timbre: 0, montant_ttc: 5, statut: 'BROUILLON', a_justificatif: false },
  { id: 5, numero: 'DEP-2026-0005', date_charge: day(-30), categorie_id: 1, categorie_nom: 'Transport', libelle: 'Carburant camion', montant_ht: 60, taux_tva: 0, montant_tva: 0, timbre: 0, montant_ttc: 60, statut: 'ANNULEE', motif_rejet: 'Doublon de saisie', a_justificatif: false },
]

export const SAMPLE = {
  '/api/charges': {
    charges: CHARGES,
    total_engage: 1667.4,
    total_paye: 449.4,
    a_approuver: 1,
    seuil_approbation: 500,
  },
  '/api/charges/categories': CATS,
}

export const STATES = [
  ['/finance/expenses (new, errors)', async (p) => {
    await p.getByRole('button', { name: /^(Nouvelle charge|New expense)$/ }).click()
    await p.getByRole('button', { name: /^(Enregistrer|Save)$/ }).click()
    await p.waitForTimeout(300)
  }],
  ['/finance/expenses (approval, refuse step)', async (p) => {
    await p.getByText('Traitement thermique').first().click()
    await p.getByRole('button', { name: /^(Refuser|Refuse)$/ }).first().click()
    await p.waitForTimeout(300)
  }],
  ['/finance/expenses (cancel confirm)', async (p) => {
    await p.getByText('Facture STEG octobre').first().click()
    await p.getByRole('button', { name: /Annuler la charge|Cancel expense/ }).click()
    await p.waitForTimeout(300)
  }],
]
