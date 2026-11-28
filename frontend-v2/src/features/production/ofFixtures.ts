export const OF_LIST = [
  { id: 7, numero: 'OF-2026-0007', produit_nom: 'Axe transmission', produit_code: 'SOFEM-001', quantite: 10, priorite: 'URGENT', statut: 'IN_PROGRESS', client_nom: 'Sotrapil', date_echeance: '2026-11-01', atelier: 'Atelier A', chef_projet_nom: 'Admin Test', operations: [{ id: 1, statut: 'COMPLETED' }, { id: 2, statut: 'IN_PROGRESS' }] },
  { id: 8, numero: 'OF-2026-0008', produit_nom: 'Bague bronze', produit_code: 'SOFEM-002', quantite: 50, priorite: 'NORMAL', statut: 'DRAFT', client_nom: 'Sotrapil', date_echeance: '2027-03-01', atelier: 'Atelier B', operations: [] },
  { id: 9, numero: 'OF-2026-0009', produit_nom: 'Axe transmission', quantite: 5, priorite: 'NORMAL', statut: 'COMPLETED', client_nom: 'Medis', date_echeance: '2026-10-01', operations: [{ id: 3, statut: 'COMPLETED' }] },
]
export const OF_DETAIL = {
  id: 7, numero: 'OF-2026-0007', produit_id: 1, produit_nom: 'Axe transmission', produit_code: 'SOFEM-001', quantite: 10, priorite: 'URGENT', statut: 'DRAFT',
  client_id: 2, client_nom: 'Sotrapil', commande_numero: 'CMD-2026-0003', date_echeance: '2026-12-20', atelier: 'Atelier A', chef_projet_nom: 'Admin Test', notes: 'Livrer vite',
  sous_traitant: null, sous_traitant_cout: 0, produit_prix_snapshot: 125, produit_prix_actuel: 125,
  cout_matieres: 40, cout_main_oeuvre: 25.5, cout_sous_traitance: 0, cout_revient: 65.5,
  operations: [
    { id: 1, ordre: 1, operation_nom: 'Tournage', statut: 'PENDING', machine_id: 1, machine_nom: 'Tour CNC', operateurs_noms: 'Sami Trabelsi', duree_reelle: null },
    { id: 2, ordre: 2, operation_nom: 'Rectification', statut: 'IN_PROGRESS', machine_id: 2, machine_nom: 'Rectifieuse', operateurs_noms: '', duree_reelle: 30 },
  ],
  bom: [{ id: 1, materiau_id: 2, materiau_nom: 'Tôle acier S355', materiau_code: 'M-002', unite: 'm²', stock_actuel: 12, quantite_requise: 20 }, { id: 2, materiau_id: 3, materiau_nom: 'Bronze CuSn8', unite: 'kg', stock_actuel: 80, quantite_requise: 5 }],
}
export const OF_DOCS = [{ id: 4, filename: 'plan.pdf', content_type: 'application/pdf', file_size: 20480, uploaded_by: 'Admin', uploaded_at: '2026-11-10T09:00:00' }]
