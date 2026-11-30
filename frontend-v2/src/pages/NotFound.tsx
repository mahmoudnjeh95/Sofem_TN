import { Link } from 'react-router-dom'
import { SearchX } from 'lucide-react'
import { useT } from '../i18n'

export function NotFound() {
  const { t } = useT()
  return (
    <div className="mx-auto mt-16 max-w-md text-center">
      <SearchX size={32} className="mx-auto mb-4 text-muted" aria-hidden />
      <h1 className="mb-2 text-xl font-semibold">{t('notFound.title')}</h1>
      <p className="mb-6 text-muted">{t('notFound.body')}</p>
      <Link to="/" className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">{t('notFound.home')}</Link>
    </div>
  )
}
