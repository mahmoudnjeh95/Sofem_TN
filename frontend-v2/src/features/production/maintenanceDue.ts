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

export type HourPlan = { compteur_heures?: number | string | null; intervalle_heures?: number | string | null; dernier_entretien_heures?: number | string | null }
export const SOON_HOURS = 50

/** Running hours left before the hour-based service (negative = overdue); null when the machine has no hour plan. */
export function hoursLeft(m: HourPlan): number | null {
  const interval = Number(m.intervalle_heures ?? 0)
  if (!(interval > 0)) return null
  return Math.round((interval - (Number(m.compteur_heures ?? 0) - Number(m.dernier_entretien_heures ?? 0))) * 10) / 10
}
export const isHoursDue = (h: number | null) => h !== null && h <= SOON_HOURS
