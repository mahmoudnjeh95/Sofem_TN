/** "2026-11-29" → "29/11/2026" (the format used everywhere in the app, whatever the browser language). */
export function isoToDisplay(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

/** Accepts "29/11/2026", "29-11-2026", "29.11.26", "29112026" or ISO "2026-11-29". Returns ISO, '' for empty, null if invalid. */
export function parseDateText(text: string): string | null {
  const s = text.trim()
  if (s === '') return ''
  let d: number, m: number, y: number
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
  if (r) { y = +r[1]; m = +r[2]; d = +r[3] } else {
    r = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{2}|\d{4})$/.exec(s) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(s)
    if (!r) return null
    d = +r[1]; m = +r[2]; y = +r[3]; if (y < 100) y += 2000
  }
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
