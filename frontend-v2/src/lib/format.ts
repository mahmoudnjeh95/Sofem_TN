import i18n from '../i18n'

/** "2026-11-29" or "2026-11-29T10:00:00" → "29/11/2026" (+ " 10:00" with time). Anything else unchanged. */
export function fmtDate(v: string | null | undefined, withTime = false): string {
  if (!v) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(v)
  if (!m) return v
  return `${m[3]}/${m[2]}/${m[1]}` + (withTime && m[4] ? ` ${m[4]}:${m[5]}` : '')
}

/** Number in the user's language with up to 3 decimals: 8633.647 → "8 633,647". */
export function fmtNum(n: number | string | null | undefined, maxDigits = 3): string {
  const x = Number(n)
  if (n === null || n === undefined || n === '' || !Number.isFinite(x)) return ''
  return new Intl.NumberFormat(i18n.language === 'en' ? 'en-GB' : 'fr-FR', { maximumFractionDigits: maxDigits }).format(x)
}

/** Readable label for a stored code (VIREMENT → "Virement"); uses `enum.<CODE>` when translated. */
export function fmtCode(code: string | null | undefined): string {
  if (!code) return ''
  const key = `enum.${code}`
  if (i18n.exists(key)) return i18n.t(key)
  const s = code.replace(/_/g, ' ').toLowerCase()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function money(n: number, currency = 'TND', lang = 'fr', digitsOverride?: number): string {
  const digits = digitsOverride ?? (currency === 'TND' ? 3 : 2)
  return new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'fr-FR', {
    style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(n)
}
