// Pure helpers for the scan / CSV stock count and receipt screen.
export type Mat = { id: number; code?: string | null; nom: string; unite?: string | null; stock_actuel?: number | null }
export type CountRow = { id: number; code: string; nom: string; unite: string; system: number; qty: number }

const norm = (s: string) => s.trim().toLowerCase()

/** Finds the item a scanned (or typed) code points to: exact code first, then exact name. */
export function findMaterial(mats: Mat[], raw: string): Mat | undefined {
  const k = norm(raw)
  if (!k) return undefined
  return mats.find((m) => m.code && norm(m.code) === k) ?? mats.find((m) => norm(m.nom) === k)
}

const num = (s: string) => {
  const v = Number(s.trim().replace(/\s/g, '').replace(',', '.'))
  return s.trim() !== '' && Number.isFinite(v) ? v : undefined
}

/**
 * Reads a spreadsheet export: one `code;quantity` pair per line (`;`, `,` or tab; decimal comma accepted).
 * A first line whose quantity is not a number is taken as a header. Quotes are stripped.
 */
export function parseCountCsv(text: string): { rows: { code: string; qty: number }[]; bad: number } {
  const rows: { code: string; qty: number }[] = []
  let bad = 0
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
  lines.forEach((line, i) => {
    const sep = line.includes(';') ? ';' : line.includes('\t') ? '\t' : ','
    const parts = line.split(sep).map((p) => p.trim().replace(/^"|"$/g, ''))
    const code = parts[0]
    // "12,5" with no other separator is a decimal comma, not two columns
    const qty = parts.length === 2 || sep !== ',' ? num(parts[1] ?? '') : num(`${parts[1]},${parts[2] ?? ''}`)
    if (!code || qty === undefined) { if (!(i === 0 && code)) bad++; return }
    rows.push({ code, qty })
  })
  return { rows, bad }
}

/** Adds `qty` to the row of this item (a repeated scan accumulates), or starts it. */
export function addToRows(rows: CountRow[], m: Mat, qty: number): CountRow[] {
  const i = rows.findIndex((r) => r.id === m.id)
  if (i >= 0) return rows.map((r, j) => (j === i ? { ...r, qty: r.qty + qty } : r))
  const system = Number(m.stock_actuel ?? 0)
  return [...rows, { id: m.id, code: m.code ?? '', nom: m.nom, unite: m.unite ?? '', system, qty }]
}

/** The stock movement each row needs: a count sets the absolute stock, a receipt adds. Rows with no change are dropped. */
export function toMovements(rows: CountRow[], mode: 'count' | 'receipt', motif: string) {
  return rows
    .filter((r) => (mode === 'count' ? r.qty !== r.system : r.qty > 0))
    .map((r) => ({ materiau_id: r.id, type: mode === 'count' ? 'AJUSTEMENT' : 'ENTREE', quantite: r.qty, motif }))
}

/** Quote-safe CSV (semicolon: opens directly in a French-locale spreadsheet). */
export function toCsv(rows: (string | number)[][]): string {
  return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n')
}
