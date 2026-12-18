import i18n from '../i18n'

const TUNIS_PARTS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** "2026-11-29" or "2026-11-29T10:00:00" → "29/11/2026" (+ " 10:00" with time). Anything else unchanged.
 *  Naive timestamps are already in business time (Africa/Tunis); one carrying a zone ("…Z", "…+00:00")
 *  is converted to Tunis time first, so a UTC audit time never shows an hour off. */
/** Locale for written dates: Arabic month and day names with Latin digits (ar-TN), as on Tunisian documents. */
export const dateLocale = (lang: string | undefined): string => (lang?.startsWith('en') ? 'en-GB' : lang?.startsWith('ar') ? 'ar-TN' : 'fr-FR')

export function fmtDate(v: string | null | undefined, withTime = false): string {
  if (!v) return ''
  if (/[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(v)) {
    const d = new Date(v)
    if (!Number.isNaN(d.getTime())) {
      const p = Object.fromEntries(TUNIS_PARTS.formatToParts(d).map((x) => [x.type, x.value]))
      return `${p.day}/${p.month}/${p.year}` + (withTime ? ` ${p.hour}:${p.minute}` : '')
    }
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(v)
  if (!m) return v
  return `${m[3]}/${m[2]}/${m[1]}` + (withTime && m[4] ? ` ${m[4]}:${m[5]}` : '')
}

/** Instant (ms) of a server timestamp. Naive timestamps are business time (Africa/Tunis, UTC+1 all
 *  year, no daylight saving): read them as such, whatever the browser's own time zone, so a timer
 *  started in Tunis does not look an hour off (or frozen) on a device set to another zone. */
export function businessTimeMs(v: string | null | undefined): number {
  if (!v) return NaN
  const iso = v.includes('T') ? v : v.replace(' ', 'T')
  return new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}+01:00`).getTime()
}

/** "HH:MM" of a server timestamp in business time (Tunis). */
export function fmtTime(v: string | null | undefined): string {
  const ms = businessTimeMs(v)
  if (Number.isNaN(ms)) return ''
  const p = Object.fromEntries(TUNIS_PARTS.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return `${p.hour}:${p.minute}`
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
  const s = new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'fr-FR', {
    style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(n)
  // Arabic text runs right to left: isolate the amount so it still reads "1 250,500 TND".
  return lang.startsWith('ar') ? `\u2066${s}\u2069` : s
}

/** First letter upper-case only ("lundi 7 décembre" → "Lundi 7 décembre"): CSS capitalize would also capitalise the month. */
export const capFirst = (s: string) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s)

/** True for a formatted zero such as "0", "0,000 TND" or "0 %" (figure tiles draw these muted). */
export const isZeroText = (v: string) => /^0([.,]0+)?(\s*\S{1,4})?$/.test(v.replace(/[\s  ]+/g, ' ').trim())
