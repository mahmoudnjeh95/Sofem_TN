import { useState } from 'react'
import { Plus, Repeat } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { useT } from '../../../i18n'
import { useAuth } from '../../../auth/authContext'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { StatusBadge } from '../../../components/StatusBadge'
import { money, fmtDate } from '../../../lib/format'
import { CHIEF_ROLES, ENTRY_ROLES, MACHINE_ROLES, PAY_ROLES, type Charge, useCharges } from './api'
import { ExpenseDetail } from './ExpenseDetail'
import { Stat, StatGrid } from '../../../components/Stat'
import { ExpenseForm } from './ExpenseForm'
import { RecurringCharges } from './RecurringCharges'

/** Charges (operating expenses): list with facets, KPIs in TND, new-expense form and a per-expense drawer with the workflow actions. */
export function ExpensesPage() {
  const { t } = useT()
  const { session } = useAuth()
  const role = session?.role ?? ''
  const canEnter = ENTRY_ROLES.includes(role)
  const canPay = PAY_ROLES.includes(role)
  const canChief = CHIEF_ROLES.includes(role)
  const canMachine = MACHINE_ROLES.includes(role)
  const q = useCharges()
  const [creating, setCreating] = useState(false)
  const [params, setParams] = useSearchParams()
  const [opened, setOpened] = useState(false)
  // ?recurring=1 (from the notification) shows the panel, also when already on this page.
  const recurring = opened || params.has('recurring')
  const setRecurring = (o: boolean) => { setOpened(o); if (!o && params.has('recurring')) setParams({}, { replace: true }) }
  const [curId, setCurId] = useState<number | null>(null)
  const rows = q.data?.charges ?? []
  const current = rows.find((c) => c.id === curId) ?? null
  const d = q.data

  const columns: Col<Charge>[] = [
    { id: 'numero', header: t('exp.col.numero'), accessor: (c) => c.numero, cell: (c) => <span className="num font-medium">{c.numero}</span> },
    { id: 'date', header: t('exp.col.date'), accessor: (c) => c.date_charge, cell: (c) => <span className="num">{fmtDate(c.date_charge)}</span> },
    { id: 'categorie', header: t('exp.col.category'), accessor: (c) => c.categorie_nom },
    {
      id: 'libelle', header: t('exp.col.label'), accessor: (c) => [c.libelle, c.fournisseur_nom].filter(Boolean).join(' '),
      cell: (c) => <div><div className="font-medium">{c.libelle}</div>{c.fournisseur_nom && <div className="text-xs text-muted">{c.fournisseur_nom}</div>}</div>,
    },
    {
      id: 'allocation', header: t('exp.col.allocation'), accessor: (c) => [c.of_numero, c.machine_nom].filter(Boolean).join(' · '),
      cell: (c) => <span className="text-sm">{[c.of_numero, c.machine_nom].filter(Boolean).join(' · ')}</span>,
    },
    { id: 'ht', header: t('exp.col.ht'), accessor: (c) => c.montant_ht, numeric: true, cell: (c) => <span className="num">{money(c.montant_ht)}</span> },
    { id: 'ttc', header: t('exp.col.ttc'), accessor: (c) => c.montant_ttc, numeric: true, cell: (c) => <span className="num font-medium">{money(c.montant_ttc)}</span> },
    { id: 'statut', header: t('exp.col.status'), accessor: (c) => c.statut, cell: (c) => <StatusBadge kind="exp" value={c.statut} /> },
  ]

  return (
    <div>
      <PageHeader
        title={t('exp.title')}
        subtitle={t('exp.subtitle')}
        actions={canEnter || canPay ? (
          <div className="flex flex-wrap gap-2">
            {canEnter && (
              <button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">
                <Plus size={16} aria-hidden />{t('exp.new')}
              </button>
            )}
            {canPay && (
              <button type="button" onClick={() => setRecurring(true)} className="inline-flex items-center gap-2 rounded-md border border-line bg-surface px-4 py-2 font-semibold hover:border-accent">
                <Repeat size={16} aria-hidden />{t('exp.rec.button')}
              </button>
            )}
          </div>
        ) : undefined}
      />
      {q.error ? <QueryError error={q.error} onRetry={() => q.refetch()} /> : (
        <>
          <StatGrid cols={3} className="mb-2">
            <Stat testId="kpi-engaged" label={t('exp.kpi.engaged')} value={d ? Number(d.total_engage) || 0 : null} format={(n) => money(n)} hint={t('exp.kpi.scope')} />
            <Stat testId="kpi-paid" label={t('exp.kpi.paid')} value={d ? Number(d.total_paye) || 0 : null} format={(n) => money(n)} hint={t('exp.kpi.scope')} />
            <Stat testId="kpi-toApprove" label={t('exp.kpi.toApprove')} value={d ? Number(d.a_approuver) || 0 : null} tone="accent" />
          </StatGrid>
          {d && <p className="mb-5 text-sm text-muted">{t('exp.kpi.threshold', { amount: money(d.seuil_approbation) })}</p>}
          <DataTable
            id="expenses"
            rows={rows}
            columns={columns}
            getRowId={(c) => c.id}
            loading={q.isLoading}
            onRowClick={(c) => setCurId(c.id)}
            exportName="expenses"
            facets={[
              { id: 'statut', label: t('exp.filter.status'), accessor: (c) => c.statut, format: (v) => t(`status.exp.${v}`, { defaultValue: String(v) }) },
              { id: 'categorie', label: t('exp.filter.category'), accessor: (c) => c.categorie_nom },
              { id: 'mois', label: t('exp.filter.month'), accessor: (c) => c.date_charge.slice(0, 7) },
            ]}
          />
        </>
      )}

      <Drawer open={creating} onOpenChange={setCreating} title={t('exp.form.title')} width="max-w-2xl">
        {creating && <ExpenseForm charges={rows} seuil={d?.seuil_approbation} canPay={canPay} canMachine={canMachine} onDone={() => setCreating(false)} />}
      </Drawer>
      <Drawer open={recurring} onOpenChange={setRecurring} title={t('exp.rec.title')} width="max-w-2xl">
        {recurring && <RecurringCharges charges={rows} canEdit={canChief} />}
      </Drawer>
      <Drawer open={!!current} onOpenChange={(o) => { if (!o) setCurId(null) }} title={current?.numero ?? ''} width="max-w-2xl">
        {current && <ExpenseDetail key={current.id} charge={current} canEnter={canEnter} canPay={canPay} canChief={canChief} />}
      </Drawer>
    </div>
  )
}
