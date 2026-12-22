import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useT } from '../i18n'
import { onTruncated, type Truncated } from '../lib/truncation'

/** Warns when a list on the current page was cut by the server's default size, so a partial list is never mistaken for the whole. */
export function TruncationNotice() {
  const { t } = useT()
  const { pathname } = useLocation()
  // The reports belong to the page where they arrived: a report from another page is simply not shown.
  const [seen, setSeen] = useState<{ page: string; cut: Record<string, Truncated> }>({ page: pathname, cut: {} })
  useEffect(() => onTruncated((x) => setSeen((s) => ({ page: pathname, cut: { ...(s.page === pathname ? s.cut : {}), [x.path]: x } }))), [pathname])
  const items = seen.page === pathname ? Object.values(seen.cut) : []
  if (!items.length) return null
  return (
    <div role="status" className="mb-4 rounded-md bg-warning-bg px-4 py-3 text-warning">
      {items.map((x) => (
        <p key={x.path}>{t('trunc.notice', { path: x.path, total: x.total ?? '?' })}</p>
      ))}
    </div>
  )
}
