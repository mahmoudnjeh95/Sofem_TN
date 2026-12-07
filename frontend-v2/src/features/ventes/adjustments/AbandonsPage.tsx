import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { StatusBadge } from '../../../components/StatusBadge'
import { money } from '../../../lib/format'
import { useAbandons, type Abandon } from './adjustApi'
import { NewAbandonDrawer } from './NewDrawers'
import { CancelBox, Dl, addBtn } from './parts'
import { CHIEF, hasRole } from './roles'

export function AbandonsPage() {
  const { t, i18n } = useT()
  const { data, isLoading, error, refetch } = useAbandons()
  const [creating, setCreating] = useState(false)
  const [cur, setCur] = useState<Abandon | null>(null)
  const [msg, setMsg] = useState('')
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)
  const st = (v: string | number) => t(`status.vadj.${v}`, { defaultValue: String(v) })
  const chief = hasRole(CHIEF)
  const columns: Col<Abandon>[] = [
    { id: 'numero', header: t('vadj.number'), accessor: (a) => a.numero, cell: (a) => <span className="num font-medium">{a.numero}</span> },
    { id: 'facture', header: t('vadj.invoice'), accessor: (a) => a.facture_numero },
    { id: 'client', header: t('vadj.client'), accessor: (a) => a.client_nom },
    { id: 'motif', header: t('vadj.ab.reason'), accessor: (a) => a.motif },
    { id: 'montant', header: t('vadj.amount'), numeric: true, accessor: (a) => Number(a.montant), cell: (a) => <span className="font-semibold">{fmt(a.montant)}</span> },
    { id: 'statut', header: t('vadj.status'), accessor: (a) => a.statut, cell: (a) => <StatusBadge kind="vadj" value={a.statut} /> },
  ]
  return (
    <div>
      <PageHeader title={t('nav.i.writeoffs')} actions={chief ? <button type="button" onClick={() => { setMsg(''); setCreating(true) }} className={addBtn}><Plus size={16} aria-hidden />{t('vadj.ab.new')}</button> : undefined} />
      {msg && <p role="status" className="mb-3 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="vadj-abandons" rows={data ?? []} columns={columns} getRowId={(a) => a.id} loading={isLoading} onRowClick={setCur} exportName="abandons"
          facets={[{ id: 'statut', label: t('vadj.status'), accessor: (a) => a.statut, format: st }, { id: 'client', label: t('vadj.client'), accessor: (a) => a.client_nom }]} />
      )}
      <NewAbandonDrawer open={creating} onOpenChange={setCreating} onCreated={setMsg} />
      <Drawer open={cur != null} onOpenChange={(o) => { if (!o) setCur(null) }} title={cur?.numero ?? ''} width="max-w-xl">
        {cur && (
          <div className="space-y-6">
            <Dl rows={[[t('vadj.invoice'), cur.facture_numero], [t('vadj.client'), cur.client_nom], [t('vadj.amount'), fmt(cur.montant)], [t('vadj.status'), <StatusBadge key="s" kind="vadj" value={cur.statut} />]]} />
            <p className="whitespace-pre-line text-sm"><span className="text-muted">{t('vadj.ab.reason')} : </span>{cur.motif}</p>
            {cur.statut === 'VALIDE' && chief && <CancelBox path={`/api/abandons/${cur.id}/annuler`} what={cur.numero} label={t('vadj.ab.cancel')} onDone={() => setCur(null)} />}
          </div>
        )}
      </Drawer>
    </div>
  )
}
