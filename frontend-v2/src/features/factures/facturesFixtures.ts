export const FAC = {
  id: 21, numero: 'FAC-0021', client_id: 5, client_name: 'Delta Mécanique', date_facture: '2026-11-21', date_echeance: '2026-12-21', statut: 'BROUILLON',
  montant_ht: 250, montant_fodec: 2.5, taux_tva: 19, montant_tva: 47.975, timbre: 1, montant_ttc: 301.475, montant_paye: 0, reste_a_payer: 301.475,
  bl_numeros: 'BL-0010', of_numero: null, commande_numero: 'CMD-0040',
}
export const FAC_DETAIL = {
  ...FAC,
  lignes: [{ id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, remise_pct: 0, taux_tva: 19, montant_ht: 250, bl_numero: 'BL-0010' }],
  tva_recap: [{ taux_tva: 19, base: 252.5, montant_tva: 47.975 }],
  bls: [{ id: 10, numero: 'BL-0010', date_livraison: '2026-11-20' }],
}
export const STATS = { total: 12, brouillon: 2, envoyee: 4, partielle: 1, payee: 5, total_ttc: 5000, total_paye: 3200, total_du: 1800 }
