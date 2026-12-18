import { isoToday } from '../../lib/dates'

export type DueOM = { type_maintenance?: string; statut: string; date_planifiee?: string | null }
export const SOON_DAYS = 7
const dayNum = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000)

/** Days until a preventive order is due (negative = overdue); null when it is not an open preventive order with a date. */
export function preventiveDueIn(o: DueOM, today = isoToday()): number | null {
  if (o.type_maintenance !== 'PREVENTIVE' || !o.date_planifiee) return null
  if (o.statut === 'TERMINE' || o.statut === 'ANNULE') return null
  const d = dayNum(o.date_planifiee) - dayNum(today)
  return Number.isNaN(d) ? null : d
}
export const isDue = (d: number | null) => d !== null && d <= SOON_DAYS
