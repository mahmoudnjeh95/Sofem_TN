import { useCallback, useState } from 'react'

export type AutoRule<T> = {
  source: keyof T
  /** Values to fill when the source has a value. */
  fills: (srcValue: unknown, ctx: any) => Partial<T>
  /** Fields reset when the source is emptied (only if they were auto-filled and not touched). */
  clears?: (keyof T)[]
  /** A saved value of those fields stays when the source changes (a quote's agreed validity when its date is corrected). */
  keepsSaved?: boolean
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === ''

/**
 * Apply auto-fill rules after `changed` was edited.
 * - fields in `touched` (user-edited) are never overwritten or cleared
 * - emptying a source clears only fields in `prevAuto`
 * - filled fields trigger their own rules (chains), cycle-safe
 * Returns a new state and the updated set of auto-filled fields.
 */
export function applyAutofill<T extends object>(
  state: T,
  touched: Set<keyof T>,
  changed: keyof T,
  rules: AutoRule<T>[],
  ctx: unknown,
  prevAuto: Set<keyof T> = new Set(),
): { next: T; auto: Set<keyof T> } {
  const next: any = { ...state }
  const auto = new Set(prevAuto)
  const queue: (keyof T)[] = [changed]
  const visited = new Set<keyof T>()

  while (queue.length) {
    const field = queue.shift()!
    if (visited.has(field)) continue
    visited.add(field)
    const value = next[field]
    for (const rule of rules.filter((r) => r.source === field)) {
      if (isEmpty(value)) {
        for (const k of rule.clears ?? []) {
          if (auto.has(k) && !touched.has(k)) {
            next[k] = undefined
            auto.delete(k)
            queue.push(k)
          }
        }
      } else {
        for (const [k, v] of Object.entries(rule.fills(value, ctx)) as [keyof T, unknown][]) {
          if (touched.has(k)) continue
          next[k] = v
          auto.add(k)
          queue.push(k)
        }
      }
    }
  }
  return { next, auto }
}

const KEY = (k: string) => 'sofem-last:' + k

/** Remember the last value a user chose for a field (e.g. default warehouse). */
export function useLastUsed(key: string): [string | null, (v: string) => void] {
  const [v, setV] = useState<string | null>(() => localStorage.getItem(KEY(key)))
  const set = useCallback(
    (val: string) => {
      localStorage.setItem(KEY(key), val)
      setV(val)
    },
    [key],
  )
  return [v, set]
}

/** `loaded`: touched fields that came from a saved document (or draft), not typed here. They are kept until their source
 *  changes: an article's saved name and price go with that article; what the user types now stays. */
export type AutoState<T> = { values: T; touched: Set<keyof T>; auto: Set<keyof T>; loaded?: Set<keyof T> }

/** Pure reducer: set one field (manual edit or programmatic) and run auto-fill rules. */
export function reduceAuto<T extends object>(
  s: AutoState<T>,
  key: keyof T,
  value: unknown,
  manual: boolean,
  rules: AutoRule<T>[],
  ctx: unknown,
): AutoState<T> {
  const values = { ...s.values, [key]: value } as T
  const touched = new Set(s.touched)
  const auto = new Set(s.auto)
  const loaded = new Set(s.loaded)
  if (manual) {
    auto.delete(key)
    if (isEmpty(value)) touched.delete(key)
    else touched.add(key)
    loaded.delete(key)
    if (s.values[key] !== value) {
      for (const rule of rules) if (rule.source === key && !rule.keepsSaved) for (const k of rule.clears ?? []) if (loaded.delete(k)) touched.delete(k)
    }
  }
  const r = applyAutofill(values, touched, key, rules, ctx, auto)
  return { values: r.next, touched, auto: r.auto, loaded }
}

/** Wraps saved values (a document being edited, a restored draft): no rule overwrites them until their source changes. */
export const asTyped = <T extends object>(values: T): AutoState<T> => {
  const keys = Object.keys(values) as (keyof T)[]
  return { values, touched: new Set(keys), auto: new Set(), loaded: new Set(keys) }
}
