import { useCallback, useRef, useState, type ReactNode } from 'react'
import { useT } from '../i18n'
import { ConfirmDialog, type ConfirmOptions } from './ConfirmDialog'
import { ConfirmCtx, type Ask } from './confirmContext'

/** Mount once near the app root; `useConfirm()` then opens the styled dialog. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useT()
  const [opts, setOpts] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<((v: boolean) => void) | null>(null)
  const settle = useCallback((v: boolean) => { resolver.current?.(v); resolver.current = null; setOpts(null) }, [])
  const ask = useCallback<Ask>((o) => new Promise<boolean>((resolve) => {
    resolver.current?.(false) // a newer question replaces an unanswered one
    resolver.current = resolve
    setOpts(o)
  }), [])
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      <ConfirmDialog open={!!opts} onCancel={() => settle(false)} onConfirm={() => settle(true)}
        title={opts?.title ?? t('confirm.title')} message={opts?.message ?? ''} confirmLabel={opts?.confirmLabel} cancelLabel={opts?.cancelLabel} tone={opts?.tone} />
    </ConfirmCtx.Provider>
  )
}

