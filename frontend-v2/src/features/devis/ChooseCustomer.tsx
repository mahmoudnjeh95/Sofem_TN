import { useMemo, useState } from 'react'
import { useT } from '../../i18n'
import { Field } from '../../components/Field'
import { SmartSelect, type Option } from '../../components/smart-select'
import { useClients } from '../../lib/queries'
import { useSetDevisClient } from './devisApi'

const PROSPECT = 'prospect'
export const CHOOSE_CUSTOMER_ID = 'q-set-client'

/** Shown on a quote saved without a customer: without one it can never become an order. */
export function ChooseCustomer({ devisId }: { devisId: number }) {
  const { t } = useT()
  const clients = useClients()
  const save = useSetDevisClient(devisId)
  const [clientId, setClientId] = useState<number | null>(null)
  const [prospect, setProspect] = useState('')
  const options = useMemo<Option[]>(() => {
    const o: Option[] = (clients.data ?? []).map((c) => ({ value: c.id, label: c.nom, hint: c.ville ?? c.code ?? undefined, keywords: [c.code ?? ''] }))
    if (prospect) o.unshift({ value: PROSPECT, label: prospect, hint: t('quotes.prospect') })
    return o
  }, [clients.data, prospect, t])

  return (
    <section aria-label={t('quotes.noCustomer')} className="mb-4 space-y-3 rounded-xl border border-accent bg-surface p-5">
      <p className="text-sm">{t('quotes.noCustomer')}</p>
      <Field label={t('quotes.customer')} htmlFor={CHOOSE_CUSTOMER_ID}>
        <SmartSelect id={CHOOSE_CUSTOMER_ID} options={options} loading={clients.isLoading} placeholder={t('quotes.customerPlaceholder')} clearable
          value={clientId ?? (prospect ? PROSPECT : null)}
          onChange={(v) => { setClientId(typeof v === 'number' ? v : null); if (v !== PROSPECT) setProspect('') }}
          onCreate={(name) => { setClientId(null); setProspect(name.trim()) }} />
      </Field>
      {!!save.error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{(save.error as Error).message}</p>}
      <button type="button" disabled={save.isPending || (clientId == null && !prospect)}
        onClick={() => save.mutate(clientId != null ? { client_id: clientId } : { client_nom: prospect })}
        className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">
        {save.isPending ? t('common.saving') : t('quotes.saveCustomer')}
      </button>
    </section>
  )
}
