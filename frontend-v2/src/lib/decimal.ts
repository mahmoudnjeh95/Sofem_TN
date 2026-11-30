/**
 * Decimal input in a French-speaking app: people type "1250,5" or paste "10 000,500".
 * A browser <input type="number"> silently drops the comma (1250,5 → 12505), and
 * Number("1250,5") is NaN. Every amount / quantity field is therefore a text input
 * with inputMode="decimal", and:
 *   - parseDecimal() reads such a string (comma or dot, spaces as thousands separators);
 *   - installDecimalInputNormalizer() rewrites what is typed in those fields as it is
 *     typed ("," → ".", spaces removed), so every page's own Number(...) parsing works.
 */

const SPACES = /[\s  ]/g

/** "1 250,5" → 1250.5 ; "" → undefined ; anything not a number → NaN */
export function parseDecimal(raw: string | number | null | undefined): number | undefined {
  if (raw == null) return undefined
  if (typeof raw === 'number') return raw
  const s = raw.replace(SPACES, '').replace(',', '.')
  if (s === '') return undefined
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN
  return Number(s)
}

/** What is kept in a decimal field while typing: digits, one dot, a leading minus. */
export function normalizeDecimalText(raw: string): string {
  return raw.replace(SPACES, '').replace(/,/g, '.')
}

const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set

function onInput(e: Event) {
  const el = e.target
  if (!(el instanceof HTMLInputElement) || el.inputMode !== 'decimal') return
  const before = el.value
  const after = normalizeDecimalText(before)
  if (after === before || !nativeValueSetter) return
  const caret = el.selectionStart ?? before.length
  const removedBeforeCaret = before.slice(0, caret).length - normalizeDecimalText(before.slice(0, caret)).length
  // The native setter bypasses React's value tracker, so React still sees the change
  // and calls the field's onChange with the normalised text.
  nativeValueSetter.call(el, after)
  const pos = Math.max(0, caret - removedBeforeCaret)
  try { el.setSelectionRange(pos, pos) } catch { /* some input types refuse selection */ }
}

let installed = false
/** Call once at start-up (capture phase runs before React's own listener). */
export function installDecimalInputNormalizer(doc: Document = document) {
  if (installed) return
  installed = true
  doc.addEventListener('input', onInput, true)
}
