export const MRP = {
  rows: [
    { id: 2, code: 'M-002', nom: 'Tôle acier S355', unite: 'm²', on_hand: 12, reserved: 30, incoming: 5, reorder_point: 20, reorder_qty: 10, net: -13, suggested_qty: 40, action: 'PURCHASE' },
    { id: 3, code: 'M-003', nom: 'Bronze CuSn8', unite: 'kg', on_hand: 25, reserved: 0, incoming: 0, reorder_point: 30, reorder_qty: 0, net: 25, suggested_qty: 5, action: 'PURCHASE' },
  ],
  nb_suggestions: 2, total_materials: 9,
}
export const MRP_ALL = { ...MRP, rows: [...MRP.rows, { id: 5, code: 'M-005', nom: 'Visserie M12', unite: 'boîte', on_hand: 100, reserved: 0, incoming: 0, reorder_point: 10, reorder_qty: 0, net: 100, suggested_qty: 0, action: null }] }
