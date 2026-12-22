import { useEffect, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { hasToaster, notify, onToasterChange } from '../lib/saved'

type Props = { text?: string | null; error?: boolean; link?: { to: string; label: string } | null; className?: string }

/**
 * A page's result message ("Invoice issued"). It is shown by the common message area at the bottom of the
 * screen; where there is none, it stays in place in the page.
 */
export function Flash({ text, error, link, className = 'mb-4' }: Props) {
  const common = useSyncExternalStore(onToasterChange, hasToaster)
  const to = link?.to, label = link?.label
  useEffect(() => {
    if (text && common) notify({ type: 'page', text, error, link: to && label ? { to, label } : undefined })
  }, [text, error, to, label, common])
  if (!text || common) return null
  return (
    <p role="status" className={`rounded-md px-4 py-3 ${error ? 'bg-danger-bg text-danger' : 'bg-success-bg text-success'} ${className}`}>
      {text} {link && <Link to={link.to} className="font-semibold underline">{link.label}</Link>}
    </p>
  )
}
