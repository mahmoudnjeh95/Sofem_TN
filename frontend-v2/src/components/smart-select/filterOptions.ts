export type Value = string | number
export type Option = { value: Value; label: string; group?: string; hint?: string; keywords?: string[] }
export type Section = { group: string | null; items: Option[] }

export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const hay = new WeakMap<Option, string>()
function haystack(o: Option): string {
  let h = hay.get(o)
  if (h === undefined) {
    h = norm([o.label, o.hint ?? '', ...(o.keywords ?? [])].join(' '))
    hay.set(o, h)
  }
  return h
}

/** Filter + group options. With an empty query, `recents` values are pulled into a leading "recent" section. */
export function filterOptions(options: Option[], query: string, recents: Value[] = []): Section[] {
  const q = norm(query.trim())
  const matched = q ? options.filter((o) => haystack(o).includes(q)) : options
  const out: Section[] = []
  let rest = matched

  if (!q && recents.length) {
    const byValue = new Map(options.map((o) => [o.value, o]))
    const rec = recents.map((v) => byValue.get(v)).filter((o): o is Option => !!o)
    if (rec.length) {
      out.push({ group: 'recent', items: rec })
      const seen = new Set(rec)
      rest = matched.filter((o) => !seen.has(o))
    }
  }

  const index = new Map<string | null, Section>()
  for (const o of rest) {
    const g = o.group ?? null
    let s = index.get(g)
    if (!s) {
      s = { group: g, items: [] }
      index.set(g, s)
      out.push(s)
    }
    s.items.push(o)
  }
  return out
}
