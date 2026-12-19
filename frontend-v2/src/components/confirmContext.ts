import { createContext, useContext } from 'react'
import type { ConfirmOptions } from './ConfirmDialog'

export type Ask = (o: ConfirmOptions) => Promise<boolean>
export const ConfirmCtx = createContext<Ask | null>(null)

/** True when a ConfirmProvider is mounted (otherwise callers fall back to window.confirm). */
export const useHasConfirm = () => useContext(ConfirmCtx) != null

/** Resolves true/false. Without a provider (isolated component tests) it falls back to window.confirm. */
export function useConfirm(): Ask {
  const ctx = useContext(ConfirmCtx)
  return ctx ?? ((o) => Promise.resolve(window.confirm(o.message)))
}
