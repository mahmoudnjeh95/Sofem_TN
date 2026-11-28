// Pure calendar logic: local-date handling, the Monday-first month grid, and mapping of the API rows
// (OF, DA, BC, BR, QC, maintenance, planning slots) to one event shape. No React, no fetching.

export type CalType = 'of' | 'da' | 'bc' | 'br' | 'qc' | 'maint' | 'slot'
/** Display and filter order. */
export const CAL_TYPES: CalType[] = ['of', 'da', 'bc', 'br', 'qc', 'maint', 'slot']

/** Type of a document, its v2 route, and the fields it is read from. */
export type Detail = { label: string; value: string }
export type CalEvent = {
  key: string
  type: CalType
  id: number
  /** Local calendar day, YYYY-MM-DD. */
  date: string
  /** Local start time HH:MM (planning slots only). */
  time: string | null
  endTime: string | null
  number: string
  title: string | null
  status: string | null
  route: string
  /** Rows for the drawer; `label` is an i18n key. */
  details: Detail[]
}

export type Cell = { date: string; day: number; inMonth: boolean; isToday: boolean; isWeekend: boolean }

const DAY_MS = 86_400_000
const pad = (n: number) => String(n).padStart(2, '0')
const isoUTC = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
/** Local calendar day of a Date, YYYY-MM-DD. */
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
/** Wall-clock stamp without an offset (how the planning page sends slots): taken as typed. */
const NAIVE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/

/** Local calendar day of an API date or stamp, YYYY-MM-DD. Date-only values are never shifted by the time zone. */
export function localDay(v: unknown): string | null {
  if (!v) return null
  const s = String(v).trim()
  if (DATE_ONLY.test(s)) return s
  if (NAIVE.test(s)) return s.slice(0, 10)
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : isoDate(d)
}

/** Local time HH:MM of an API stamp; null for a date-only value. */
export function localTime(v: unknown): string | null {
  if (!v) return null
  const s = String(v).trim()
  if (DATE_ONLY.test(s)) return null
  if (NAIVE.test(s)) return s.slice(11, 16)
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * Weeks (rows of 7 cells) covering a month, Monday first. Days outside the month are blank cells
 * (inMonth false), so an event never shows twice.
 * Computed in UTC so DST changes cannot add or drop a day.
 */
export function monthWeeks(year: number, month0: number, todayIso: string): Cell[][] {
  const first = Date.UTC(year, month0, 1)
  const daysInMonth = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate()
  const offset = (new Date(first).getUTCDay() + 6) % 7
  const total = Math.ceil((offset + daysInMonth) / 7) * 7
  const cells: Cell[] = []
  for (let i = 0; i < total; i++) {
    const d = new Date(first + (i - offset) * DAY_MS)
    const date = isoUTC(d)
    const dow = d.getUTCDay()
    cells.push({
      date,
      day: d.getUTCDate(),
      inMonth: i >= offset && i < offset + daysInMonth,
      isToday: date === todayIso,
      isWeekend: dow === 0 || dow === 6,
    })
  }
  const weeks: Cell[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

/** The month `delta` months away from (year, month0); December rolls into January and back. */
export function shiftMonth(year: number, month0: number, delta: number): { year: number; month: number } {
  const d = new Date(Date.UTC(year, month0 + delta, 1))
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() }
}

/** The v2 page that holds the document (the list page when there is no detail page). */
export function routeFor(type: CalType, id: number | string): string {
  switch (type) {
    case 'of': return `/production/work-orders/${id}`
    case 'bc': return `/purchasing/orders/${id}`
    case 'br': return `/purchasing/receipts/${id}`
    case 'da': return '/purchasing/requests'
    case 'qc': return '/production/quality'
    case 'maint': return '/production/maintenance'
    case 'slot': return '/production/planning'
  }
}

type Row = Record<string, any>
type Pick = {
  day: string | null
  time?: string | null
  endTime?: string | null
  number: unknown
  title: unknown
  status: unknown
  details: [string, unknown][]
}

const text = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const person = (prenom: unknown, nom: unknown): string | null => text([prenom, nom].filter(Boolean).join(' ') || null)

function build(type: CalType, row: Row, p: Pick): CalEvent | null {
  if (!p.day) return null
  return {
    key: `${type}-${row.id}`,
    type,
    id: Number(row.id),
    date: p.day,
    time: p.time ?? null,
    endTime: p.endTime ?? null,
    number: text(p.number) ?? `#${row.id}`,
    title: text(p.title),
    status: text(p.status),
    route: routeFor(type, row.id),
    details: p.details.flatMap(([label, value]) => (text(value) === null ? [] : [{ label, value: String(value) }])),
  }
}

const MAPPERS: Record<CalType, (r: Row) => CalEvent | null> = {
  of: (r) => build('of', r, {
    day: localDay(r.date_echeance), number: r.numero, title: r.produit_nom, status: r.statut,
    details: [['cal.f.client', r.client_nom], ['cal.f.quantity', r.quantite], ['cal.f.priority', r.priorite]],
  }),
  da: (r) => build('da', r, {
    day: localDay(r.date_besoin), number: r.numero, title: r.description, status: r.statut,
    details: [['cal.f.material', r.materiau_nom], ['cal.f.of', r.of_numero]],
  }),
  bc: (r) => build('bc', r, {
    day: localDay(r.date_livraison_prevue), number: r.numero, title: r.fournisseur, status: r.statut,
    details: [['cal.f.da', r.da_numero]],
  }),
  br: (r) => build('br', r, {
    day: localDay(r.date_reception), number: r.numero, title: r.fournisseur, status: r.statut,
    details: [['cal.f.bc', r.bc_numero]],
  }),
  qc: (r) => build('qc', r, {
    day: localDay(r.date_control), number: r.cq_numero, title: r.produit_nom, status: r.statut,
    details: [['cal.f.of', r.of_numero], ['cal.f.controlType', r.type_controle], ['cal.f.operator', person(r.operateur_prenom, r.operateur_nom)]],
  }),
  maint: (r) => build('maint', r, {
    day: localDay(r.date_planifiee), number: r.om_numero, title: r.titre ?? r.description, status: r.statut,
    details: [['cal.f.machine', r.machine_nom], ['cal.f.technician', person(r.technicien_prenom, r.technicien_nom)], ['cal.f.priority', r.priorite]],
  }),
  slot: (r) => build('slot', r, {
    day: localDay(r.date_debut), time: localTime(r.date_debut), endTime: localTime(r.date_fin),
    number: r.of_numero, title: r.titre ?? r.machine_nom, status: r.statut,
    details: [['cal.f.machine', r.machine_nom], ['cal.f.operator', person(r.operateur_prenom, r.operateur_nom)], ['cal.f.planType', r.type]],
  }),
}

/** Maps one source's payload to events. Anything that is not an array (e.g. an error object) gives no events. */
export function mapRows(type: CalType, rows: unknown): CalEvent[] {
  if (!Array.isArray(rows)) return []
  return rows.flatMap((r) => {
    const ev = MAPPERS[type](r as Row)
    return ev ? [ev] : []
  })
}

/** Events per local day. All-day events first, then timed events by start time, then type order and number. */
export function groupByDay(events: CalEvent[]): Map<string, CalEvent[]> {
  const byDay = new Map<string, CalEvent[]>()
  for (const ev of events) {
    const list = byDay.get(ev.date) ?? []
    list.push(ev)
    byDay.set(ev.date, list)
  }
  for (const list of byDay.values()) {
    list.sort((a, b) =>
      (a.time ?? '').localeCompare(b.time ?? '')
      || CAL_TYPES.indexOf(a.type) - CAL_TYPES.indexOf(b.type)
      || a.number.localeCompare(b.number, undefined, { numeric: true }))
  }
  return byDay
}
