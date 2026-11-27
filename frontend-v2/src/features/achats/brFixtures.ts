export const BR = {
  id: 30, numero: 'BR-0030', br_numero: 'BR-0030', bc_id: 14, bc_numero: 'BC-0014', fournisseur: 'Aciers du Sahel', statut: 'EN_ATTENTE', date_reception: '2026-11-25', posted_to_stock: false, montant_ht: 0,
  lignes: [
    { id: 101, bc_ligne_id: 1, description: 'Tôle acier S355 10 mm', unite: 'm²', materiau_id: 2, materiau_nom: 'Tôle acier S355', quantite_commandee: 20, quantite_recue: 0, prix_unitaire: null, prix_wac: 96 },
    { id: 102, bc_ligne_id: 2, description: 'Visserie', unite: 'boîte', materiau_id: 5, materiau_nom: 'Visserie M12', quantite_commandee: 4, quantite_recue: 0, prix_unitaire: null, prix_wac: 0 },
  ],
}
export const BR_LIST = [BR, { ...BR, id: 31, numero: 'BR-0031', br_numero: 'BR-0031', statut: 'COMPLET', posted_to_stock: true, montant_ht: 1920 }]
