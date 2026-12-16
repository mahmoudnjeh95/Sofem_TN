export const CMD = {
  id: 40, numero: 'CMD-0040', devis_id: 3, devis_numero: 'DEV-0003', client_id: 5, client_name: 'Delta Mécanique', date_commande: '2026-11-10',
  date_livraison_prevue: '2026-12-10', montant_ht: 250, montant_fodec: 2.5, taux_tva: 19, montant_tva: 47.975, timbre: 1, montant_ttc: 301.475,
  statut: 'CONFIRMEE', statut_global: 'CONFIRMEE', statut_production: 'NON_PRODUIT', statut_facturation: 'NON_FACTURE', statut_paiement: 'NON_PAYE',
  montant_facture: 0, montant_paye_total: 0, notes: '',
}
export const CMD_DETAIL = {
  ...CMD,
  lignes: [{ id: 1, produit_id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, montant_ht: 250 }],
  ordres_fabrication: [], encaissements: [], bons_livraison: [], restes: [],
}
export const CMD_RICH = {
  ...CMD_DETAIL, statut_global: 'PARTIELLEMENT_LIVREE', statut_production: 'PARTIELLEMENT_LIVRE', statut_facturation: 'PARTIELLEMENT_FACTURE', statut_paiement: 'PARTIELLEMENT_PAYE',
  montant_facture: 150, montant_paye_total: 100,
  ordres_fabrication: [{ id: 7, numero: 'OF-0007', statut: 'IN_PROGRESS', quantite: 2, quantite_livree: 1, bl_numero: 'BL-0003', bl_statut: 'LIVRE_PARTIEL', facture_numero: 'FA-0009', facture_statut: 'EMISE' }],
  bons_livraison: [{ id: 3, numero: 'BL-0010', statut: 'LIVRE', date_livraison: '2026-11-20', montant_ttc: 120, facture_numero: 'FA-0011' }],
  encaissements: [{ id: 1, numero: 'ENC-0001', methode: 'VIREMENT', montant: 100, date_paiement: '2026-11-25', statut: 'VALIDE', montant_affecte: 100 }],
  restes: [{ id: 1, designation: 'Axe transmission Ø120', quantite: 2, livre: 1, prevu: 0, reste: 1 }],
}
