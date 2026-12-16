import { addable, layoutError, moveBlock, newBlock, overlaps, resizeBlock, setGeometry, type Block, type Layout } from './layout'
import { parseColumns } from '../settings/settingsSchema'

const blk = (over: Partial<Block> = {}): Block => ({ id: 'b', type: 'client', x: 10, y: 10, w: 50, h: 20, page: 'first', ...over })
const lay = (blocks: Block[]): Layout => ({ version: 1, suite_y: 18, blocks })

test('moving snaps to the millimetre and stays on the page', () => {
  expect(moveBlock(blk(), 3.4, 2.6)).toMatchObject({ x: 13, y: 13 })
  expect(moveBlock(blk(), -50, -50)).toMatchObject({ x: 0, y: 0 })
  expect(moveBlock(blk(), 500, 500)).toMatchObject({ x: 160, y: 277 })
  expect(moveBlock(blk(), 0.3, 0, 0.5).x).toBe(10.5)
})

test('resizing keeps a minimum size and the page edge', () => {
  expect(resizeBlock(blk(), 10, 5)).toMatchObject({ w: 60, h: 25 })
  expect(resizeBlock(blk(), -100, -100)).toMatchObject({ w: 2, h: 1 })
  expect(resizeBlock(blk(), 500, 500)).toMatchObject({ w: 200, h: 287 })
})

test('typed geometry is applied within bounds; garbage is ignored', () => {
  expect(setGeometry(blk(), 'x', 300).x).toBe(160)
  expect(setGeometry(blk(), 'w', Number('abc'))).toEqual(blk())
})

test('new blocks get unique ids; one-off blocks leave the palette once placed', () => {
  const l = lay([blk({ id: 'texte', type: 'texte' }), blk({ id: 'lignes', type: 'lignes' })])
  expect(newBlock(l, 'texte').id).toBe('texte2')
  expect(newBlock(l, 'texte')).toMatchObject({ text: '', align: 'left' })
  expect(addable(l)).not.toContain('lignes')
  expect(addable(l)).toContain('texte')
})

test('the lines table is required; overlaps are reported', () => {
  expect(layoutError(lay([blk()]))).toBe('noTable')
  expect(layoutError(lay([blk({ type: 'lignes' })]))).toBeNull()
  expect(overlaps(lay([blk({ id: 'a' }), blk({ id: 'b', x: 40 }), blk({ id: 'c', x: 100 })]))).toEqual([['a', 'b']])
  expect(overlaps(lay([blk({ id: 'a' }), blk({ id: 'b', x: 40, visible: false })]))).toEqual([])
})

test('invoice columns: order kept, unknown and duplicates dropped, default when empty', () => {
  expect(parseColumns('total_ttc, ref,xx,ref')).toEqual(['total_ttc', 'ref'])
  expect(parseColumns('')).toEqual(['qte', 'unite', 'pu', 'remise', 'tva', 'total_ht'])
})
