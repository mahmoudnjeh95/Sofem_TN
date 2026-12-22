/** "A change was saved": every successful write reports here, and <SavedToast> says so on screen. */
export type Saved = { method: string; numero?: string }
type Listener = (s: Saved) => void
const listeners = new Set<Listener>()

// Writes that change nothing the person asked to save: sign-in, previews, calculations, background calls.
const NOT_A_SAVE = /^\/api\/auth\/(?!users)|^\/api\/shifts\/|^\/api\/notifications\/lues|^\/api\/pricing\/quote|preview|apercu|estimate|\/analyser$|\/tester$/

export function onSaved(fn: Listener): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function reportSaved(method: string, url: string, data: unknown) {
  if (method === 'GET' || NOT_A_SAVE.test(url.split('?')[0])) return
  const numero = (data as { numero?: unknown } | undefined)?.numero
  listeners.forEach((l) => l({ method, numero: typeof numero === 'string' ? numero : undefined }))
}
