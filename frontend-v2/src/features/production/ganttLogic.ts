/** Parses "YYYY-MM-DD HH:MM:SS" and ISO stamps alike (as local time). */
export function parseStamp(s: string): Date {
  return new Date(s.includes('T') ? s : s.replace(' ', 'T'))
}

export type Bar = { left: number; width: number; clippedStart: boolean; clippedEnd: boolean }
const DAY = 86_400_000
const MIN_WIDTH = 1

/** Position of an item in a window of `days` days starting at `startIso`, in percent; null when entirely outside. */
export function barLayout(item: { date_debut: string; date_fin: string }, startIso: string, days: number): Bar | null {
  const w0 = parseStamp(startIso + 'T00:00:00').getTime()
  const w1 = w0 + days * DAY
  const s = parseStamp(item.date_debut).getTime()
  let e = parseStamp(item.date_fin).getTime()
  if (Number.isNaN(s) || Number.isNaN(e)) return null
  if (e < s) e = s
  if (e <= w0 || s >= w1) return null
  const cs = Math.max(s, w0), ce = Math.min(e, w1)
  const left = ((cs - w0) / (w1 - w0)) * 100
  const width = Math.min(100 - left, Math.max(MIN_WIDTH, ((ce - cs) / (w1 - w0)) * 100))
  return { left, width, clippedStart: s < w0, clippedEnd: e > w1 }
}

export type Lane<T> = { name: string | null; items: T[] }
/** One lane per machine (alphabetical), items without machine in a final unnamed lane. */
export function groupLanes<T extends { machine_nom?: string | null }>(items: T[]): Lane<T>[] {
  const map = new Map<string, T[]>()
  const none: T[] = []
  for (const it of items) {
    if (!it.machine_nom) { none.push(it); continue }
    map.set(it.machine_nom, [...(map.get(it.machine_nom) ?? []), it])
  }
  const lanes: Lane<T>[] = [...map.keys()].sort((a, b) => a.localeCompare(b)).map((name) => ({ name, items: map.get(name)! }))
  if (none.length) lanes.push({ name: null, items: none })
  return lanes
}
