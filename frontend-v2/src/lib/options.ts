import { norm } from '../components/smart-select/filterOptions'
import type { Option } from '../components/smart-select'

/** SmartSelect options from free-text values seen in data + suggested defaults, de-duplicated (case/accent-insensitive). Defaults win spelling. */
export function optionsFrom(existing: (string | null | undefined)[], defaults: string[] = []): Option[] {
  const seen = new Map<string, string>()
  for (const v of [...defaults, ...existing]) {
    const s = (v ?? '').trim()
    if (s && !seen.has(norm(s))) seen.set(norm(s), s)
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'fr')).map((v) => ({ value: v, label: v }))
}
