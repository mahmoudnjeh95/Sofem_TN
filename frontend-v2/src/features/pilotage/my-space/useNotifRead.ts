import { useEffect, useMemo, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../../lib/api'
import { useOptimisticMutation } from '../../../lib/queries'

export type NotifKey = { type: string; doc_id?: number; title: string; ref?: string | null }
export const LEGACY_READ_KEY = 'me.readNotifs'
export const LUES_KEY = ['me', 'notifications', 'lues'] as const
type Lues = { keys: string[] }

/** Stable key of a derived notification (also the server's notif_key). `ref` identifies the items behind a count, so other items are a new alert. */
export const nKey = (n: NotifKey) => `${n.type}:${n.doc_id ?? ''}:${n.title}${n.ref ? `:${n.ref}` : ''}`

function legacyKeys(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(LEGACY_READ_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length <= 300).slice(-500) : []
  } catch { return [] }
}

/** Read state of the notifications, stored on the server per user (survives devices). */
export function useNotifRead(enabled: boolean) {
  const qc = useQueryClient()
  const lues = useQuery({ queryKey: LUES_KEY, enabled, queryFn: () => api<Lues>('/api/notifications/lues') })
  const mark = useOptimisticMutation<string[]>({
    mutationFn: (keys) => api('/api/notifications/lues', { body: { keys } }),
    targets: [{ queryKey: LUES_KEY, apply: (cur: Lues, keys) => ({ keys: Array.from(new Set([...cur.keys, ...keys])) }) }],
  })

  // One-time import of the browser-only read state, then clear it (only once the server has it).
  const imported = useRef(false)
  useEffect(() => {
    if (!enabled || !lues.isSuccess || imported.current) return
    imported.current = true
    const old = legacyKeys()
    if (!old.length) { try { localStorage.removeItem(LEGACY_READ_KEY) } catch { /* ignore */ } return }
    api('/api/notifications/lues', { body: { keys: old } })
      .then(() => { try { localStorage.removeItem(LEGACY_READ_KEY) } catch { /* ignore */ } void qc.invalidateQueries({ queryKey: LUES_KEY }) })
      .catch(() => { imported.current = false /* keep them locally, retry on next load */ })
  }, [enabled, lues.isSuccess, qc])

  const readSet = useMemo(() => new Set(lues.data?.keys ?? []), [lues.data])
  return { isRead: (k: string) => readSet.has(k), markRead: (keys: string[]) => { if (keys.length) mark.mutate(keys) }, loaded: lues.isSuccess }
}
