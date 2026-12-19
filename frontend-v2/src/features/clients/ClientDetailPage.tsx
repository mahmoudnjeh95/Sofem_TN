import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { useT } from '../../i18n'
import { api } from '../../lib/api'
import { money } from '../../lib/format'
import { Drawer } from '../../components/Drawer'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { useClients } from '../../lib/queries'
import { useClientSituation } from '../devis/devisApi'
import { CLIENT_FORM_ID, ClientForm } from './ClientForm'

type Doc = { id: number; numero: string; statut?: string; statut_global?: string; montant_ttc?: number | string | null }
const rows = (d: unknown): Doc[] => (Array.isArray(d) ? (d as Doc[]) : Array.isArray((d as { items?: Doc[] } | null)?.items) ? (d as { items: Doc[] }).items : [])

/** Last documents of a customer; a role that may not read the list (403) just gets no section. */
function useRecent(path: string, clientId: number) {
  return useQuery({
    queryKey: ['client-recent', path, clientId],
    queryFn: () => api<unknown>(path, { params: { client_id: clientId, limit: 5 } }).then(rows),
    retry: false,
    staleTime: 30_000,
  })
}

function Recent({ title, path, clientId, base, kind, status }: { title: string; path: string; clientId: number; base: string; kind: 'devis' | 'commande' | 'facture'; status: (d: Doc) => string | undefined }) {
  const { t, i18n } = useT()
  const { data, isError } = useRecent(path, clientId)
  if (isError) return null
  return (
    <section aria-label={title} className="rounded-lg border border-line bg-surface p-4">
      <h2 className="mb-2 font-semibold">{title}</h2>
      {!data?.length ? (
        <p className="text-sm text-muted">{t('customers.detail.noDocs')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {data.slice(0, 5).map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
              <Link to={`${base}/${d.id}`} className="num font-medium text-accent hover:underline">{d.numero}</Link>
              <span className="flex items-center gap-3">
                {d.montant_ttc != null && <span className="num">{money(Number(d.montant_ttc), 'TND', i18n.language, 3)}</span>}
                {status(d) && <StatusBadge kind={kind} value={status(d)!} />}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function ClientDetailPage() {
  const { t, i18n } = useT()
  const { id } = useParams()
  const cid = Number(id)
  const { data: clients, isLoading, error, refetch } = useClients({ showInactive: true })
  const situation = useClientSituation(Number.isFinite(cid) ? cid : null)
  const [open, setOpen] = useState(false)
  const [error2, setError2] = useState('')
  const [busy, setBusy] = useState(false)
  const back = { to: '/sales/customers', label: t('nav.i.customers') }

  if (error) return <div><PageHeader title={t('nav.i.customers')} back={back} /><QueryError error={error} onRetry={() => refetch()} /></div>
  if (isLoading) return <p className="text-muted" role="status">{t('common.loading')}</p>
  const client = clients?.find((c) => c.id === cid)
  if (!client) return <div><PageHeader title={t('nav.i.customers')} back={back} /><p role="alert">{t('customers.detail.notFound')}</p></div>

  const fmt = (n: number | null | undefined) => (n == null ? '—' : money(Number(n), 'TND', i18n.language, 3))
  const delay = client.delai_paiement_jours == null ? '—' : client.delai_paiement_jours === 0 ? t('common.cash') : t('common.days', { n: client.delai_paiement_jours })
  const facts: [string, string][] = [
    [t('customers.code'), client.code ?? '—'],
    [t('customers.taxId'), client.matricule_fiscal || '—'],
    [t('customers.contact'), client.contact || '—'],
    [t('customers.phone'), client.telephone || '—'],
    [t('customers.email'), client.email || '—'],
    [t('customers.address'), [client.adresse, client.ville, client.pays].filter(Boolean).join(', ') || '—'],
    [t('customers.payMode'), client.mode_reglement || '—'],
    [t('customers.payDelay'), delay],
    [t('customers.creditLimit'), fmt(client.plafond_credit)],
  ]
  const s = situation.data

  return (
    <div>
      <PageHeader
        title={client.nom}
        subtitle={client.actif === false ? t('customers.inactive') : undefined}
        back={back}
        actions={<button type="button" onClick={() => { setError2(''); setOpen(true) }} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Pencil size={16} aria-hidden />{t('customers.edit')}</button>}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-label={t('customers.detail.identity')} className="rounded-lg border border-line bg-surface p-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {facts.map(([k, v]) => (<div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>))}
          </dl>
        </section>
        {s && (
          <section aria-label={t('customers.detail.balance')} className="rounded-lg border border-line bg-surface p-4">
            <h2 className="mb-2 font-semibold">{t('customers.detail.balance')}</h2>
            <p className="num text-2xl font-semibold" data-testid="outstanding">{fmt(s.encours?.total)}</p>
            {/* Where the total comes from: it is wider than "Créances clients", which counts issued invoices only. */}
            <dl className="mt-3 space-y-1 text-sm" data-testid="outstanding-breakdown">
              {([['customers.detail.balanceInvoices', s.encours?.factures], ['customers.detail.balanceDrafts', s.encours?.brouillons], ['customers.detail.balanceBl', s.encours?.bl_non_factures]] as const)
                .filter(([, v]) => Number(v ?? 0) > 0.0005)
                .map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-muted">{t(k)}</dt><dd className="num">{fmt(v)}</dd></div>)}
            </dl>
            <p className="mt-2 text-xs text-muted">{t('customers.detail.balanceHint')}</p>
            {s.depasse && <p role="alert" className="mt-1 text-sm text-danger">{t('customers.detail.overLimit')}</p>}
          </section>
        )}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Recent title={t('nav.i.quotes')} path="/api/devis" clientId={cid} base="/sales/quotes" kind="devis" status={(d) => d.statut} />
        <Recent title={t('nav.i.orders')} path="/api/commandes-client" clientId={cid} base="/sales/orders" kind="commande" status={(d) => d.statut_global} />
        <Recent title={t('nav.i.invoices')} path="/api/factures" clientId={cid} base="/sales/invoices" kind="facture" status={(d) => d.statut} />
      </div>
      <Drawer
        open={open}
        onOpenChange={setOpen}
        title={t('customers.edit')}
        footer={
          <>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
            <button type="submit" form={CLIENT_FORM_ID} disabled={busy} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{busy ? t('common.saving') : t('common.save')}</button>
          </>
        }
      >
        {open && <ClientForm key={client.id} client={client} all={clients ?? []} onDone={() => setOpen(false)} onError={setError2} error={error2} onBusy={setBusy} />}
      </Drawer>
    </div>
  )
}
