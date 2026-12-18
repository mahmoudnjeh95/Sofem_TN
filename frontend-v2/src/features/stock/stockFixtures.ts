export const DASH = {
  period: 'month', scope_label: '12 derniers mois',
  summary: { materials: 9, alerts: 2, low_stock: 1, value_total: 15250.5, mouvements: 14, materiaux_mouvements: 5, entree_qty: 120, sortie_qty: 45, ajustement_qty: -3, net_qty: 75 },
  materials: [],
  alerts_list: [
    { id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_actuel: 12, stock_minimum: 20, pct_stock: 60, valeur_stock: 1152 },
    { id: 7, code: 'M-007', nom: 'Visserie M12', unite: 'boîte', stock_actuel: 0, stock_minimum: 5, pct_stock: 0, valeur_stock: 0 },
  ],
  movements: [
    { id: 1, type: 'ENTREE', quantite: 20, stock_avant: 12, stock_apres: 32, motif: 'Réapprovisionnement', created_at: '2026-11-20T10:00:00', materiau_nom: 'Tôle acier S355', unite: 'm²', of_numero: null },
    { id: 2, type: 'SORTIE', quantite: 5, stock_avant: 32, stock_apres: 27, motif: 'Production', created_at: '2026-11-21T09:00:00', materiau_nom: 'Tôle acier S355', unite: 'm²', of_numero: 'OF-12' },
  ],
  timeline: [{ period_label: '2026-10', entree_qty: 50, sortie_qty: 20 }, { period_label: '2026-11', entree_qty: 70, sortie_qty: 25 }],
  by_type: [{ type: 'ENTREE', mouvements: 8, quantite: 120 }],
  top_movers: [{ id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', mouvements: 9, quantite_totale: 80 }],
}
export const WAREHOUSES = [
  { id: 1, code: 'PRINC', nom: 'Entrepôt principal', adresse: 'Sfax', is_default: true, nb_bins: 3, qte_totale: 250 },
  { id: 2, code: 'ATELIER', nom: 'Atelier 2', adresse: null, is_default: false, nb_bins: 0, qte_totale: 0 },
]
export const BINS = [{ id: 11, warehouse_id: 1, code: 'A-01', zone: 'A', description: 'Allée A', qte: 120 }]
export const QUANTS = [
  { id: 101, materiau_code: 'M-002', materiau_nom: 'Tôle acier S355', unite: 'm²', quantity: 12, unit_cost: 96, lot_number: 'L-1', warehouse_code: 'PRINC', bin_code: 'A-01' },
  { id: 102, materiau_code: 'M-003', materiau_nom: 'Bronze CuSn8', unite: 'kg', quantity: 80, unit_cost: 24, lot_number: null, warehouse_code: 'PRINC', bin_code: null },
]
export const ATP = [
  { id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', stock_minimum: 20, on_hand: 12, reserved: 30, incoming: 5, available: -18, projected: -13 },
  { id: 3, code: 'M-003', nom: 'Bronze CuSn8', unite: 'kg', stock_minimum: 30, on_hand: 80, reserved: 10, incoming: 0, available: 70, projected: 70 },
  { id: 5, code: 'M-005', nom: 'Peinture', unite: 'L', stock_minimum: 0, on_hand: 20, reserved: 25, incoming: 10, available: -5, projected: 5 },
]
