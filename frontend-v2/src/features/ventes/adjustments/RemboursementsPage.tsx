import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { StatusBadge } from '../../../components/StatusBadge'
import { money, fmtDate } from '../../../lib/format'
import { useRemboursements, type Remboursement } from './adjustApi'
import { NewRemboursementDrawer } from './NewDrawers'
import { CancelBox, Dl, addBtn } from './parts'
import { CHIEF, FINANCE, hasRole } from './roles'

export function RemboursementsPage() {
  const { t, i18n } = useT()
  const { data, isLoading, error, refetch } = useRemboursements()
  const [creating, setCreating] = useState(false)
  const [cur, setCur] = useState<Remboursement | null>(null)
  const [msg, setMsg] = useState('')
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)
  const st = (v: string | number) => t(`status.vadj.${v}`, { defaultValue: String(v) })
  const mt = (v: string | number) => t(`vadj.rb.method.${v}`, { defaultValue: String(v) })
  const source = (r: Remboursement) => (r.avoir_numero ? t('vadj.rb.fromAvoir', { numero: r.avoir_numero }) : t('vadj.rb.fromAvance', { numero: r.encaissement_numero ?? '' }))
  const columns: Col<Remboursement>[] = [
    { id: 'numero', header: t('vadj.number'), accessor: (r) => r.numero, cell: (r) => <span className="num font-medium">{r.numero}</span> },
    { id: 'date', header: t('vadj.date'), accessor: (r) => (r.date_remboursement ?? '').slice(0, 10) },
    { id: 'client', header: t('vadj.client'), accessor: (r) => r.client_nom },
    { id: 'source', header: t('vadj.rb.source'), accessor: source },
    { id: 'methode', header: t('vadj.rb.methodLabel'), accessor: (r) => mt(r.methode) },
    { id: 'montant', header: t('vadj.amount'), numeric: true, accessor: (r) => Number(r.montant), cell: (r) => <span className="font-semibold">{fmt(r.montant)}</span> },
    { id: 'statut', header: t('vadj.status'), accessor: (r) => r.statut, cell: (r) => <StatusBadge kind="vadj" value={r.statut} /> },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.refunds')} actions={hasRole(FINANCE) ? <button type="button" onClick={() => { setMsg(''); setCreating(true) }} className={addBtn}><Plus size={16} aria-hidden />{t('vadj.rb.new')}</button> : undefined} />
      {msg && <p role="status" className="mb-3 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="vadj-remb" rows={data ?? []} columns={columns} getRowId={(r) => r.id} loading={isLoading} onRowClick={setCur} exportName="remboursements"
          facets={[{ id: 'statut', label: t('vadj.status'), accessor: (r) => r.statut, format: st }, { id: 'methode', label: t('vadj.rb.methodLabel'), accessor: (r) => r.methode, format: mt }, { id: 'client', label: t('vadj.client'), accessor: (r) => r.client_nom }]} />
      )}
      <NewRemboursementDrawer open={creating} onOpenChange={setCreating} onCreated={setMsg} />
      <Drawer open={cur != null} onOpenChange={(o) => { if (!o) setCur(null) }} title={cur?.numero ?? ''} width="max-w-xl">
        {cur && (
          <div className="space-y-6">
            <Dl rows={[[t('vadj.client'), cur.client_nom], [t('vadj.rb.source'), source(cur)], [t('vadj.amount'), fmt(cur.montant)], [t('vadj.rb.methodLabel'), mt(cur.methode)], [t('vadj.date'), fmtDate(cur.date_remboursement)], [t('vadj.rb.reference'), cur.reference], [t('vadj.status'), <StatusBadge key="s" kind="vadj" value={cur.statut} />]]} />
            {cur.notes && <p className="whitespace-pre-line text-sm">{cur.notes}</p>}
            {cur.statut === 'VALIDE' && hasRole(CHIEF) && <CancelBox path={`/api/remboursements/${cur.id}/annuler`} what={cur.numero} label={t('vadj.rb.cancel')} onDone={() => setCur(null)} />}
          </div>
        )}
      </Drawer>
    </div>
  )
}
