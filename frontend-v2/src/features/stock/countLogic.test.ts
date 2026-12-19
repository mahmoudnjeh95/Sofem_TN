import { addToRows, findMaterial, parseCountCsv, toCsv, toMovements } from './countLogic'
import { reorderSuggestions } from './reorderLogic'

const mats = [{ id: 1, code: 'M-001', nom: 'Tôle', unite: 'm²', stock_actuel: 10 }, { id: 2, code: 'M-002', nom: 'Vis', unite: 'pcs', stock_actuel: 0 }]

test('finds an item by scanned code (case and spaces ignored) or exact name', () => {
  expect(findMaterial(mats, ' m-001\n')?.id).toBe(1)
  expect(findMaterial(mats, 'vis')?.id).toBe(2)
  expect(findMaterial(mats, 'nope')).toBeUndefined()
  expect(findMaterial(mats, '  ')).toBeUndefined()
})
test('reads semicolon, comma and tab CSV, skips a header, accepts decimal commas and counts bad lines', () => {
  expect(parseCountCsv('\uFEFFcode;quantité\r\nM-001;12,5\r\n"M-002";3\r\nM-003;abc\r\n')).toEqual({ rows: [{ code: 'M-001', qty: 12.5 }, { code: 'M-002', qty: 3 }], bad: 1 })
  expect(parseCountCsv('M-001,4\nM-002\t7')).toEqual({ rows: [{ code: 'M-001', qty: 4 }, { code: 'M-002', qty: 7 }], bad: 0 })
  expect(parseCountCsv('M-001,4,5')).toEqual({ rows: [{ code: 'M-001', qty: 4.5 }], bad: 0 })
})
test('repeated scans accumulate on one row', () => {
  let rows = addToRows([], mats[0], 1)
  rows = addToRows(rows, mats[0], 1)
  expect(rows).toEqual([{ id: 1, code: 'M-001', nom: 'Tôle', unite: 'm²', system: 10, qty: 2 }])
})
test('a count sets the stock and skips unchanged rows; a receipt adds', () => {
  const rows = [{ id: 1, code: 'a', nom: 'a', unite: '', system: 10, qty: 8 }, { id: 2, code: 'b', nom: 'b', unite: '', system: 5, qty: 5 }]
  expect(toMovements(rows, 'count', 'm')).toEqual([{ materiau_id: 1, type: 'AJUSTEMENT', quantite: 8, motif: 'm' }])
  expect(toMovements(rows, 'receipt', 'm').map((m) => m.type)).toEqual(['ENTREE', 'ENTREE'])
})
test('csv export quotes cells', () => { expect(toCsv([['a"b', 1]])).toBe('"a""b";"1"') })
test('reorder suggestions use the reorder point and quantity, else the minimum', () => {
  const r = reorderSuggestions([
    { id: 1, nom: 'A', stock_actuel: 3, stock_minimum: 5, reorder_point: 10, reorder_qty: 40 } as never,
    { id: 2, nom: 'B', stock_actuel: 2, stock_minimum: 5 },
    { id: 3, nom: 'C', stock_actuel: 9, stock_minimum: 5 },
    { id: 4, nom: 'D', stock_actuel: 1, stock_minimum: 5, actif: false } as never,
  ])
  expect(r.map((x) => [x.id, x.suggested])).toEqual([[1, 40], [2, 8]])
})
