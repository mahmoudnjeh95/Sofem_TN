export const BL_STOCK = {
  id: 10, numero: 'BL-0010', bl_numero: 'BL-0010', type_bl: 'STOCK', statut: 'DRAFT', client_id: 5, client_nom: 'Delta Mécanique', commande_numero: 'CMD-0040',
  date_livraison: '2026-11-20', destinataire: 'Delta Mécanique', adresse: 'Route de Gabès', montant_ht: 250, montant_ttc: 301.475, facture_numero: null,
  lignes: [{ id: 1, produit_id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, remise_pct: 0, montant_ht: 250, lots: [] }],
}
export const BL_OF = { id: 11, numero: 'BL-0011', bl_numero: 'BL-0011', type_bl: 'OF', statut: 'LIVRE', client_nom: 'Tunisie Câbles', of_numero: 'OF-0007', produit_nom: 'Bague bronze', quantite: 10, date_livraison: '2026-11-18', lignes: [] }
export const BL_LIST = [
  { ...BL_STOCK, produit_nom: 'Axe transmission Ø120', quantite: 2 },
  { ...BL_OF },
]
export const BL_OF_OPEN = { ...BL_OF, statut: 'DRAFT', destinataire: 'Tunisie Câbles', adresse: 'Zone industrielle, Tunis', date_livraison: null }
