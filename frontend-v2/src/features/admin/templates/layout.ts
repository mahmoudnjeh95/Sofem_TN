// Invoice layout drawn in the template designer (backend: pdf_facture.clean_layout / render_layout).
// Everything is in millimetres on an A4 page (210 × 297), from its top-left corner.

export const PAGE_W = 210
export const PAGE_H = 297

export type BlockType =
  | 'logo' | 'societe' | 'titre' | 'bandeau' | 'client' | 'infos' | 'lignes' | 'recap_tva' | 'totaux' | 'lettres'
  | 'mention' | 'conditions' | 'rib' | 'notes' | 'mention_bas' | 'texte' | 'qr' | 'signature' | 'pied'
export type PageKind = 'first' | 'last' | 'all'
export type Block = {
  id: string; type: BlockType; x: number; y: number; w: number; h: number; page: PageKind; visible?: boolean
  size?: number; align?: 'left' | 'center' | 'right'; text?: string; bold?: boolean
}
export type Layout = { version: 1; suite_y: number; blocks: Block[] }

/** Every block type, in the order of the "add a block" palette. `once`: at most one on the page. */
export const BLOCK_TYPES: { type: BlockType; once: boolean; w: number; h: number; page: PageKind }[] = [
  { type: 'logo', once: true, w: 28, h: 28, page: 'first' },
  { type: 'societe', once: true, w: 85, h: 28, page: 'first' },
  { type: 'titre', once: true, w: 75, h: 28, page: 'first' },
  { type: 'bandeau', once: false, w: 210, h: 1.5, page: 'first' },
  { type: 'client', once: true, w: 90, h: 22, page: 'first' },
  { type: 'infos', once: true, w: 180, h: 10, page: 'first' },
  { type: 'lignes', once: true, w: 180, h: 120, page: 'first' },
  { type: 'recap_tva', once: true, w: 80, h: 22, page: 'last' },
  { type: 'totaux', once: true, w: 70, h: 42, page: 'last' },
  { type: 'lettres', once: true, w: 105, h: 10, page: 'last' },
  { type: 'mention', once: true, w: 105, h: 8, page: 'last' },
  { type: 'conditions', once: true, w: 105, h: 12, page: 'last' },
  { type: 'rib', once: true, w: 105, h: 9, page: 'last' },
  { type: 'notes', once: true, w: 105, h: 12, page: 'last' },
  { type: 'mention_bas', once: true, w: 180, h: 8, page: 'last' },
  { type: 'qr', once: true, w: 24, h: 30, page: 'last' },
  { type: 'signature', once: true, w: 60, h: 22, page: 'last' },
  { type: 'texte', once: false, w: 80, h: 8, page: 'first' },
  { type: 'pied', once: true, w: 210, h: 14, page: 'all' },
]

export const MIN_W = 2
export const MIN_H = 1

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** Rounded to `step` mm (1 by default; 0.5 when the block is thin). */
export const snap = (v: number, step = 1) => Math.round(v / step) * step

/** The block moved by (dx, dy) mm, kept inside the page. */
export function moveBlock(b: Block, dx: number, dy: number, step = 1): Block {
  return { ...b, x: clamp(snap(b.x + dx, step), 0, PAGE_W - b.w), y: clamp(snap(b.y + dy, step), 0, PAGE_H - b.h) }
}

/** The block resized from its bottom-right corner by (dw, dh) mm, kept inside the page. */
export function resizeBlock(b: Block, dw: number, dh: number, step = 1): Block {
  return { ...b, w: clamp(snap(b.w + dw, step), MIN_W, PAGE_W - b.x), h: clamp(snap(b.h + dh, step), MIN_H, PAGE_H - b.y) }
}

/** A field typed in the properties panel, applied and kept inside the page. */
export function setGeometry(b: Block, key: 'x' | 'y' | 'w' | 'h', v: number): Block {
  if (!Number.isFinite(v)) return b
  if (key === 'x') return { ...b, x: clamp(v, 0, PAGE_W - b.w) }
  if (key === 'y') return { ...b, y: clamp(v, 0, PAGE_H - b.h) }
  if (key === 'w') return { ...b, w: clamp(v, MIN_W, PAGE_W - b.x) }
  return { ...b, h: clamp(v, MIN_H, PAGE_H - b.y) }
}

/** A new block of `type`, placed at the top-left of the free area, with a unique id. */
export function newBlock(layout: Layout, type: BlockType): Block {
  const def = BLOCK_TYPES.find((d) => d.type === type) ?? BLOCK_TYPES[0]
  let n = 1
  while (layout.blocks.some((b) => b.id === (n === 1 ? type : `${type}${n}`))) n++
  const b: Block = { id: n === 1 ? type : `${type}${n}`, type, x: 15, y: 15, w: def.w, h: def.h, page: def.page, visible: true }
  if (type === 'texte') return { ...b, text: '', size: 9, align: 'left' }
  return { ...b, x: Math.min(15, PAGE_W - b.w), w: Math.min(b.w, PAGE_W) }
}

/** Types still available in the palette (one-off blocks already on the page are left out). */
export function addable(layout: Layout): BlockType[] {
  return BLOCK_TYPES.filter((d) => !d.once || !layout.blocks.some((b) => b.type === d.type)).map((d) => d.type)
}

/** What blocks the page on save: the lines table is required. */
export function layoutError(layout: Layout): 'noTable' | null {
  return layout.blocks.some((b) => b.type === 'lignes') ? null : 'noTable'
}

/** Overlapping visible blocks (shown as a warning, not an error). First-page and last-page blocks
 *  share the page of a one-page invoice, so every pair counts. */
export function overlaps(layout: Layout): [string, string][] {
  const out: [string, string][] = []
  const vis = layout.blocks.filter((b) => b.visible !== false && b.type !== 'bandeau')
  for (let i = 0; i < vis.length; i++)
    for (let j = i + 1; j < vis.length; j++) {
      const a = vis[i], b = vis[j]
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) out.push([a.id, b.id])
    }
  return out
}
