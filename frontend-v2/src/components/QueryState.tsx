import { useT } from '../i18n'
import { ApiError } from '../lib/api'

/** Error panel for a failed query: explains a 403, offers a retry otherwise. */
export function QueryError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useT()
  const forbidden = error instanceof ApiError && error.status === 403
  return (
    <div role="alert" className="mx-auto mt-12 max-w-md rounded-xl border border-line bg-surface p-6 text-center">
      <p className="mb-1 font-medium">{forbidden ? t('common.forbidden') : t('common.loadError')}</p>
      {!forbidden && error instanceof Error && <p className="mb-4 text-sm text-muted">{error.message}</p>}
      {!forbidden && onRetry && (
        <button type="button" onClick={onRetry} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('common.retry')}</button>
      )}
    </div>
  )
}
