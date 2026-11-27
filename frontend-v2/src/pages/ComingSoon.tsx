import { Hammer } from 'lucide-react'
import { useT } from '../i18n'

export function ComingSoon() {
  const { t } = useT()
  return (
    <div className="mx-auto mt-16 max-w-md text-center">
      <Hammer size={32} className="mx-auto mb-4 text-muted" aria-hidden />
      <h1 className="mb-2 text-xl font-semibold">{t('soon.title')}</h1>
      <p className="mb-6 text-muted">{t('soon.body')}</p>
      <a href="/admin/" className="rounded-md border border-line px-4 py-2 font-medium hover:bg-surface-3">{t('soon.legacy')}</a>
    </div>
  )
}
