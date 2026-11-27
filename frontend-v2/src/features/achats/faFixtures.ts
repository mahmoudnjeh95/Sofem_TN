export const FA = {
  id: 50, numero: 'FA-0050', fa_numero: 'FA-0050', fournisseur: 'Aciers du Sahel', numero_fournisseur: 'F-2026-889', date_facture: '2026-11-22', date_echeance: '2027-01-21', statut: 'NEW', source: 'BR',
  montant_ht: 1920, montant_tva: 364.8, timbre: 1, montant_ttc: 2285.8, montant_paye: 0, bc_numero: 'BC-0014',
}
export const FA_DETAIL = {
  ...FA,
  lignes: [{ id: 1, description: 'Tôle acier S355 10 mm', quantite: 20, unite: 'm²', prix_unitaire_snapshot: 96, montant: 1920, taux_tva: 19, montant_tva: 364.8 }],
}
export const FA_LIST = [FA, { ...FA, id: 51, numero: 'FA-0051', fa_numero: 'FA-0051', statut: 'PAYEE', montant_paye: 2285.8, fournisseur: 'Bronze Import' }]
