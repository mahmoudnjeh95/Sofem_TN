import { norm, type Option } from '../smart-select/filterOptions'

/** Parse text copied from Excel/Sheets (tab-separated, quoted cells allowed) into a matrix of cells. */
export function parseClipboard(text: string): string[][] {
  if (!text) return []
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let i = 0
  const endCell = () => { row.push(cell); cell = '' }
  const endRow = () => { endCell(); rows.push(row); row = [] }
  while (i < text.length) {
    const ch = text[i]
    if (ch === '"' && cell === '') {
      i++
      while (i < text.length) {
        if (text[i] === '"') {
          if (text[i + 1] === '"') { cell += '"'; i += 2; continue }
          i++
          break
        }
        cell += text[i++]
      }
      continue
    }
    if (ch === '\t') { endCell(); i++; continue }
    if (ch === '\r' && text[i + 1] === '\n') { endRow(); i += 2; continue }
    if (ch === '\n' || ch === '\r') { endRow(); i++; continue }
    cell += ch
    i++
  }
  if (cell !== '' || row.length > 0) endRow()
  return rows
}

/** Parse a number typed or pasted in French or English style ("1 234,50", "1,234.50", "19 %"). */
export function parseNumber(input: string): number | undefined {
  const m = /-?\d[\d\s\u00a0.,]*/.exec(input)
  if (!m) return undefined
  let s = m[0].replace(/[\s\u00a0]/g, '').replace(/[.,]+$/, '')
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    const dec = lastComma > lastDot ? ',' : '.'
    const thousands = dec === ',' ? /\./g : /,/g
    s = s.replace(thousands, '').replace(dec, '.')
  } else if (lastComma >= 0) {
    s = s.replace(/,(?=.*,)/g, '').replace(',', '.')
  } else if ((s.match(/\./g) ?? []).length > 1) {
    s = s.replace(/\./g, '')
  }
  const n = Number(s)
  return Number.isFinite(n) ? n : undefined
}

/** Resolve pasted text to a dropdown option: exact label/code/keyword first, then a unique partial label. */
export function matchOption(options: Option[], text: string): Option | undefined {
  const q = norm(text.trim())
  if (!q) return undefined
  const exact = options.find((o) => [o.label, o.hint ?? '', ...(o.keywords ?? [])].some((v) => v && norm(v) === q))
  if (exact) return exact
  const partial = options.filter((o) => norm(o.label).includes(q))
  return partial.length === 1 ? partial[0] : undefined
}
