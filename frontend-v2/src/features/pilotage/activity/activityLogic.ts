import { dateLocale } from '../../../lib/format'
export type ActivityRow = {
  id: number
  action: string
  entity_type: string
  entity_id?: number | null
  document_numero?: string | null
  user_id?: number | null
  user_nom?: string | null
  user_nom_db?: string | null
  user_prenom_db?: string | null
  old_value?: unknown
  new_value?: unknown
  changes_summary?: string | null
  created_at: string
}

export type ActivityPage = { total: number; offset: number; limit: number; rows: ActivityRow[]; has_more: boolean }
export type ActivityStats = { by_action_type: { action: string; entity_type: string; count: number }[]; top_active_users: { user_nom: string; activity_count: number }[] }

/** The API caps `limit` at 500; 200 keeps each chunk light while the table stays responsive. */
export const PAGE_SIZE = 200

/** Presets map straight onto the API's `hours` window. `custom` uses a date range. */
export const PERIODS = ['24', '168', '720', '2160', 'custom'] as const
export type Period = (typeof PERIODS)[number]

const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000

/**
 * Hours to request so the API window reaches back to the start of `from` (local midnight), rounded up.
 * The API only knows "last N hours", so the lower bound of a custom range is pushed through `hours`.
 */
export function hoursForRange(from: string, now: number): number {
  const start = new Date(`${from}T00:00:00`).getTime()
  if (Number.isNaN(start)) return 24
  return Math.max(1, Math.ceil((now - start) / HOUR_MS))
}

/** Client-side upper bound for a custom range (the API has no `to`). Both bounds are whole local days, inclusive. */
export function inRange(iso: string, from: string, to: string): boolean {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return true
  const lower = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity
  const upper = to ? new Date(`${to}T00:00:00`).getTime() + DAY_MS : Infinity
  return t >= lower && t < upper
}

export function fmtDateTime(iso: string, lang: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(dateLocale(lang), { dateStyle: 'short', timeStyle: 'medium' })
}

export function userName(r: ActivityRow, system: string): string {
  const current = [r.user_prenom_db, r.user_nom_db].filter(Boolean).join(' ').trim()
  return current || r.user_nom || system
}

export const refOf = (r: ActivityRow): string => r.document_numero || (r.entity_id != null ? `#${r.entity_id}` : '—')

/** Old/new values arrive as objects, or as JSON text if the column is stored as text. */
export function parsePayload(v: unknown): unknown {
  if (typeof v !== 'string') return v
  try {
    return JSON.parse(v)
  } catch {
    return v
  }
}

const asObject = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

export type DiffRow = { key: string; before: unknown; after: unknown; changed: boolean }

/**
 * Field-by-field view of an entry's payload. `changed` is only set when both sides exist and differ,
 * so a creation or a deletion reads as a plain list. Returns null when a payload is not an object.
 */
export function diffRows(oldV: unknown, newV: unknown): DiffRow[] | null {
  const o = asObject(parsePayload(oldV))
  const n = asObject(parsePayload(newV))
  if (!o && !n) return null
  const keys = [...new Set([...Object.keys(o ?? {}), ...Object.keys(n ?? {})])]
  return keys.map((key) => {
    const before = o?.[key]
    const after = n?.[key]
    const changed = !!o && !!n && JSON.stringify(before) !== JSON.stringify(after)
    return { key, before, after, changed }
  })
}
