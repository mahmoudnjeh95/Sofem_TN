import { Link } from 'react-router-dom'
import { PackagePlus } from 'lucide-react'
import { useT } from '../../i18n'
import type { ProduitCree } from './devisApi'

/**
 * After an order is confirmed (directly or from a quote): the catalogue products just made from
 * the articles typed as new, each with a link straight to its sheet to complete it (family,
 * stock article, VAT, bill of materials…), and how many still wait for a manager.
 */
export function NewProductsCreated({ created, pending }: { created: ProduitCree[]; pending: number }) {
  const { t } = useT()
  const toComplete = created.filter((p) => p.a_completer)
  const linked = created.filter((p) => !p.a_completer)
  if (created.length === 0 && pending === 0) return null
  return (
    <section role="status" aria-label={t('np.title')} data-testid="new-products-created" className="mb-4 rounded-xl border border-accent bg-accent-bg p-4 text-sm">
      {toComplete.length > 0 && (
        <>
          <p className="mb-2 flex items-center gap-2 font-semibold text-accent"><PackagePlus size={16} aria-hidden />{t('np.created', { count: toComplete.length })}</p>
          <ul className="space-y-1">
            {toComplete.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3">
                <span className="num text-muted">{p.code}</span><span className="font-medium">{p.nom}</span>
                <Link to={`/stock/products?edit=${p.id}`} className="font-semibold text-accent underline">{t('np.complete')}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {linked.length > 0 && <p className="mt-2 text-muted">{t('np.linked', { lines: linked.map((p) => `« ${p.nom} »`).join(', ') })}</p>}
      {pending > 0 && <p className="mt-2 text-warning">{t('np.pending', { count: pending })}</p>}
    </section>
  )
}
