// A list the server cut at its default size (response header X-Truncated: true) must never look complete.
// api.ts reports it here; the shell shows a notice (components/TruncationNotice).
export type Truncated = { path: string; total: number | null }

const listeners = new Set<(t: Truncated) => void>()

/** Subscribe to "a list arrived incomplete". Returns an unsubscribe function. */
export function onTruncated(fn: (t: Truncated) => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
export function reportTruncated(t: Truncated) {
  listeners.forEach((l) => l(t))
}
