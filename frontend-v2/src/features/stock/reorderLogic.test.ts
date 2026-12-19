import { mergeReorder, type Reorder } from './reorderLogic'

const thr = (p: Partial<Reorder>): Reorder => ({ id: 1, code: 'M1', nom: 'Tôle', unite: 'kg', stock: 5, threshold: 10, suggested: 20, supplier: 'A', source: 'threshold', ...p })
const mrp = (p: object) => ({ id: 1, code: 'M1', nom: 'Tôle', unite: 'kg', on_hand: 5, reserved: 0, incoming: 0, reorder_point: 10, net: 5, suggested_qty: 30, ...p })

test('MRP shortages are added, labelled and de-duplicated', () => {
  const out = mergeReorder([thr({})], [mrp({}), mrp({ id: 2, code: 'M2', nom: 'Bronze', suggested_qty: 7 }), mrp({ id: 3, suggested_qty: 0 })], { 2: 'B' })
  expect(out).toHaveLength(2)
  expect(out.find((r) => r.id === 1)).toMatchObject({ source: 'both', suggested: 30 })
  expect(out.find((r) => r.id === 2)).toMatchObject({ source: 'mrp', suggested: 7, supplier: 'B' })
})
test('threshold-only lines stay as they are', () => {
  expect(mergeReorder([thr({})], [])).toEqual([thr({})])
})
