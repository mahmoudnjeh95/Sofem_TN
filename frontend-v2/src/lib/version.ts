import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { ApiError } from './api'

// Optimistic locking, client side. The server numbers every edit of a document (`version`); an edit sends the
// version it was made from (`ifMatch`) and is refused with 409 VERSION_CONFLICT when someone saved in between.

/** The server refused the edit because the document changed since it was opened. */
export const isVersionConflict = (e: unknown): boolean => e instanceof ApiError && e.status === 409 && e.code === 'VERSION_CONFLICT'

/** The version of the document currently shown (read from the cached detail query), for one-click actions such as a
 *  status change. Forms must NOT use this: they pin the version when they load, or a background refresh would
 *  quietly replace it and hide a conflict. */
export const shownVersion = (qc: QueryClient, key: QueryKey): number | undefined => {
  const v = (qc.getQueryData(key) as { version?: unknown } | undefined)?.version
  return typeof v === 'number' ? v : undefined
}

/** After a refused edit, reload what is shown so the screen matches what is really saved. */
export const reloadOnConflict = (qc: QueryClient, key: QueryKey) => (e: unknown) => {
  if (isVersionConflict(e)) void qc.invalidateQueries({ queryKey: key })
}
