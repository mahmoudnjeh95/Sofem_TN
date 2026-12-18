// Locale-aware date labels for the calendar. Dates are local calendar days (YYYY-MM-DD), built without UTC.
import { dateLocale } from '../../../lib/format'

// Arabic (ar-TN): Arabic day and month names, Latin digits
export const localeOf = (lang: string): string => dateLocale(lang)

/** Local-midnight Date for a YYYY-MM-DD day. */
export function dayFromIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** "novembre 2026" (lower case; the page capitalises through CSS). */
export function monthTitle(year: number, month0: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(year, month0, 1))
}

/** Seven short weekday names, Monday first. */
export function weekdayNames(locale: string): string[] {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  // 2024-01-01 was a Monday.
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 1 + i)))
}

/** "lundi 20 novembre 2026". */
export function dayTitle(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(dayFromIso(iso))
}
