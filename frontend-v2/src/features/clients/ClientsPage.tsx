import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Pencil, Plus } from 'lucide-react'
import { useT } from '../../i18n'
import { DataTable, type Col } from '../../components/data-table'
import { Drawer } from '../../components/Drawer'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { StatusBadge } from '../../components/StatusBadge'
import { money } from '../../lib/format'
import { useClients, type Client } from '../../lib/queries'
import { CLIENT_FORM_ID, ClientForm } from './ClientForm'

export function ClientsPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const [showInactive, setShowInactive] = useState(false)
  const { data, isLoading, error, refetch } = useClients({ showInactive })
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState<Client | null>(null)
  const [error2, setError2] = useState('')
  const [busy, setBusy] = useState(false)

  const openEdit = (c: Client) => { setCurrent(c); setError2(''); setOpen(true) }
  const columns: Col<Client>[] = [
    { id: 'code', header: t('customers.code'), accessor: (c) => c.code, cell: (c) => <Link to={`/sales/customers/${c.id}`} onClick={(e) => e.stopPropagation()} aria-label={t('customers.detail.open', { name: c.nom })} className="num text-accent hover:underline">{c.code}</Link> },
    { id: 'nom', header: t('customers.name'), accessor: (c) => c.nom, cell: (c) => <span className="font-medium">{c.nom}</span> },
    { id: 'ville', header: t('customers.city'), accessor: (c) => c.ville },
    { id: 'tel', header: t('customers.phone'), accessor: (c) => c.telephone },
    { id: 'mode', header: t('customers.payMode'), accessor: (c) => c.mode_reglement },
    { id: 'delai', header: t('customers.payDelay'), accessor: (c) => c.delai_paiement_jours, cell: (c) => (c.delai_paiement_jours == null ? '—' : c.delai_paiement_jours === 0 ? t('common.cash') : t('common.days', { n: c.delai_paiement_jours })) },
    { id: 'plafond', header: t('customers.creditLimit'), numeric: true, accessor: (c) => c.plafond_credit, cell: (c) => (c.plafond_credit == null ? '—' : money(c.plafond_credit, 'TND', i18n.language, 0)) },
    { id: 'actif', header: t('customers.status'), accessor: (c) => (c.actif === false ? t('customers.inactive') : t('customers.active')), cell: (c) => <StatusBadge kind="client" value={c.actif === false ? 'INACTIF' : 'ACTIF'} />, hidden: !showInactive },
  ]

  columns.push({ id: 'actions', header: '', sortable: false, accessor: () => '', cell: (c) => <button type="button" aria-label={t('customers.editNamed', { name: c.nom })} title={t('customers.edit')} onClick={(e) => { e.stopPropagation(); openEdit(c) }} onKeyDown={(e) => e.stopPropagation()} className="rounded-md p-2 text-muted hover:bg-surface-3 hover:text-fg"><Pencil size={15} aria-hidden /></button> })

  const openNew = () => { setCurrent(null); setError2(''); setOpen(true) }

  return (
    <div>
      <PageHeader
        title={t('nav.i.customers')}
        actions={
          <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('customers.new')}</button>
        }
      />
      {error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : (
        <DataTable
          id="clients"
          rows={data ?? []}
          columns={columns}
          getRowId={(c) => c.id}
          loading={isLoading}
          onRowClick={(c) => navigate(`/sales/customers/${c.id}`)}
          facets={[{ id: 'ville', label: t('customers.filterCity'), accessor: (c) => c.ville }]}
          exportName="clients"
          empty={{ text: t('empty.customers'), action: <button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-accent-bg"><Plus size={14} aria-hidden />{t('empty.action.customers')}</button> }}
          actions={<label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />{t('customers.showInactive')}</label>}
        />
      )}
      <Drawer
        open={open}
        onOpenChange={setOpen}
        title={current ? t('customers.edit') : t('customers.new')}
        footer={
          <>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>
            <button type="submit" form={CLIENT_FORM_ID} disabled={busy} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{busy ? t('common.saving') : t('common.save')}</button>
          </>
        }
      >
        {open && <ClientForm key={current?.id ?? 'new'} client={current} all={data ?? []} onDone={() => setOpen(false)} onError={setError2} error={error2} onBusy={setBusy} />}
      </Drawer>
    </div>
  )
}
