import { useT } from '../../i18n'
import { useFARapprochement, type MatchStatut } from './achatsApi'

const TONE: Record<MatchStatut, string> = { OK: 'text-success', QTE: 'bg-warning-bg text-warning', PRIX: 'bg-warning-bg text-warning', QTE_PRIX: 'bg-danger-bg text-danger', SANS_BC: 'bg-surface-3 text-muted' }
const th = 'pb-2 font-medium text-end'

/** Purchase order / goods receipt / supplier invoice side by side; differing lines are highlighted. Hidden when there is nothing to compare. */
export function FAMatch({ id, fmt }: { id: number; fmt: (n: number | null | undefined) => string }) {
  const { t } = useT()
  const { data } = useFARapprochement(id)
  if (!data || data.lignes.length === 0) return null
  const n = (v: number | null) => (v == null ? '—' : String(v))
  return (
    <section aria-label={t('pinv.match.title')} className="mt-4 rounded-xl border border-line bg-surface p-5">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="font-semibold">{t('pinv.match.title')}</h2>
        <span role="status" className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${data.ok ? 'bg-success-bg text-success' : 'bg-warning-bg text-warning'}`}>
          {data.ok ? t('pinv.match.ok') : t('pinv.match.gaps', { count: data.nb_ecarts })}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-start text-sm">
          <thead><tr className="text-muted">
            <th className="pb-2 text-start font-medium">{t('pinv.description')}</th>
            <th className={th}>{t('pinv.match.ordered')}</th><th className={th}>{t('pinv.match.received')}</th><th className={th}>{t('pinv.match.invoiced')}</th>
            <th className={th}>{t('pinv.match.orderedPrice')}</th><th className={th}>{t('pinv.match.invoicedPrice')}</th><th className={th}>{t('pinv.match.result')}</th>
          </tr></thead>
          <tbody>
            {data.lignes.map((l) => {
              const qtyBad = l.statut === 'QTE' || l.statut === 'QTE_PRIX'
              const priceBad = l.statut === 'PRIX' || l.statut === 'QTE_PRIX'
              return (
                <tr key={l.fa_ligne_id} data-testid={`match-${l.statut}`} className="border-t border-line">
                  <td className="py-2">{l.description}</td>
                  <td className="num py-2 text-end">{n(l.qte_commandee)}</td>
                  <td className="num py-2 text-end">{n(l.qte_recue)}</td>
                  <td className={`num py-2 text-end ${qtyBad ? 'font-semibold text-danger' : ''}`}>{n(l.qte_facturee)}</td>
                  <td className="num py-2 text-end">{l.prix_commande == null ? '—' : fmt(l.prix_commande)}</td>
                  <td className={`num py-2 text-end ${priceBad ? 'font-semibold text-danger' : ''}`}>{fmt(l.prix_facture)}</td>
                  <td className="py-2 text-end"><span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[l.statut]}`}>{t(`pinv.match.s.${l.statut}`)}</span></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
