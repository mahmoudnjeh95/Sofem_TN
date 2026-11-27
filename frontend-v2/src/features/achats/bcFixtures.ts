export const BC = {
  id: 14, numero: 'BC-0014', bc_numero: 'BC-0014', fournisseur: 'Aciers du Sahel', statut: 'DRAFT', date_commande: '2026-11-20', date_livraison_prevue: '2026-12-05', da_numero: null, notes: 'Urgent',
  lignes: [{ id: 1, bc_id: 14, materiau_id: 2, materiau_nom: 'Tôle acier S355', description: 'Tôle acier S355 10 mm', quantite: 20, unite: 'm²' }],
}
export const BC_LIST = [BC, { ...BC, id: 15, numero: 'BC-0015', bc_numero: 'BC-0015', fournisseur: 'Bronze Import', statut: 'RECU' }]
export const MATERIAUX = [
  { id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, prix_wac: 96, fournisseur: 'Aciers du Sahel', actif: true },
  { id: 3, code: 'M-003', nom: 'Bronze CuSn8', unite: 'kg', stock_actuel: 80, stock_minimum: 30, prix_wac: 24, fournisseur: 'Bronze Import', actif: true },
]
export const FOURNISSEURS = [{ id: 3, nom: 'Aciers du Sahel', statut: 'ACTIF' }, { id: 4, nom: 'Bronze Import', statut: 'ACTIF' }]
