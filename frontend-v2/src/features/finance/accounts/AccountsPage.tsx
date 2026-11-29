import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { StatusBadge } from '../../../components/StatusBadge'
import { useAuth } from '../../../auth/AuthProvider'
import { fmtDay, tnd, useComptes, useVirements, ADMIN_ROLES, CHIEF_ROLES, FIN_ROLES, type Compte, type Virement } from './api'
import { AccountDrawer } from './AccountDrawer'
import { PeriodPanel } from './Period'
import { TransferDetail, TransferForm, TransfersTab } from './Transfers'

type Tab = 'accounts' | 'transfers'
type Side = { kind: 'account'; compte: Compte | null } | { kind: 'transfer' } | { kind: 'virement'; v: Virement } | null

/** Bank and cash accounts: balances, account drawer (details, ledger, cash counts, reconciliation), internal transfers and the closed period. */
export function AccountsPage() {
  const { t, i18n } = useT()
  const lang = i18n.language
  const { session } = useAuth()
  const role = session?.role ?? ''
  const canFin = FIN_ROLES.includes(role)
  const canChief = CHIEF_ROLES.includes(role)
  const isAdmin = ADMIN_ROLES.includes(role)
  const [tab, setTab] = useState<Tab>('accounts')
  const [side, setSide] = useState<Side>(null)
  const comptes = useComptes()
  const virements = useVirements(canFin)
  const data = comptes.data
  const list = data?.comptes ?? []
  const close = () => setSide(null)

  const cols: Col<Compte>[] = [
    { id: 'nom', header: t('acct.colName'), accessor: (c) => c.nom, cell: (c) => (
      <div>
        <div className="font-medium">{c.nom}</div>
        <div className="num text-xs text-muted">{c.code}</div>
      </div>
    ) },
    { id: 'type', header: t('acct.colType'), accessor: (c) => c.type, cell: (c) => t(`acct.type.${c.type}`) },
    { id: 'banque', header: t('acct.colBank'), accessor: (c) => c.banque_nom ?? null },
    { id: 'solde', header: t('acct.colBalance'), numeric: true, accessor: (c) => Number(c.solde), cell: (c) => (
      <span className={Number(c.solde) < 0 ? 'num font-semibold text-danger' : 'num font-semibold'}>{tnd(c.solde, lang)}</span>
    ) },
    { id: 'ouverture', header: t('acct.colOpening'), accessor: (c) => c.date_ouverture, cell: (c) => fmtDay(c.date_ouverture), hidden: true },
    { id: 'non_rapproches', header: t('acct.colUnmatched'), numeric: true, accessor: (c) => (c.type === 'BANQUE' ? c.non_rapproches : null), cell: (c) => (c.type === 'BANQUE' ? c.non_rapproches : '') },
    { id: 'statut', header: t('acct.colStatus'), accessor: (c) => (c.actif ? 'ACTIF' : 'INACTIF'), cell: (c) => <StatusBadge kind="acct" value={c.actif ? 'ACTIF' : 'INACTIF'} /> },
  ]

  const cards = data && (
    <div className="grid gap-4 sm:grid-cols-3">
      <div className="rounded-xl border border-line bg-surface p-4">
        <p className="text-sm text-muted">{t('acct.totalAvailable')}</p>
        <p className="num text-2xl font-semibold text-success">{tnd(data.total, lang)}</p>
        <p className="text-sm text-muted">{t('acct.totalBanks')} {tnd(data.total_banque, lang)} · {t('acct.totalCash')} {tnd(data.total_caisse, lang)}</p>
      </div>
    </div>
  )

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav.i.accounts')} subtitle={t('acct.subtitle')} actions={
        <>
          {canFin && (
            <button type="button" onClick={() => setSide({ kind: 'transfer' })} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('acct.transfer')}</button>
          )}
          {canChief && (
            <button type="button" onClick={() => setSide({ kind: 'account', compte: null })} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover">
              <Plus size={16} aria-hidden />{t('acct.new')}
            </button>
          )}
        </>
      } />

      <div role="tablist" aria-label={t('nav.i.accounts')} className="flex gap-1 border-b border-line">
        {([['accounts', t('acct.tabAccounts')], ['transfers', t('acct.tabTransfers')]] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg'}`}>
            {label}
          </button>
        ))}
      </div>

      {comptes.error ? <QueryError error={comptes.error} onRetry={() => comptes.refetch()} /> : (
        <>
          {tab === 'accounts' && (
            <div className="space-y-5">
              {cards}
              <DataTable id="acct-accounts" rows={list} columns={cols} getRowId={(c) => c.id} loading={comptes.isLoading} exportName="comptes-tresorerie"
                onRowClick={(c) => setSide({ kind: 'account', compte: c })}
                facets={[
                  { id: 'type', label: t('acct.filterType'), accessor: (c) => c.type, format: (v) => t(`acct.type.${v}`) },
                  { id: 'statut', label: t('acct.filterActive'), accessor: (c) => (c.actif ? 'ACTIF' : 'INACTIF'), format: (v) => t(`status.acct.${v}`) },
                ]} />
              <PeriodPanel lockedUntil={data?.periode_cloturee_au ?? null} isAdmin={isAdmin} />
            </div>
          )}
          {tab === 'transfers' && (
            virements.error ? <QueryError error={virements.error} onRetry={() => virements.refetch()} /> : (
              <TransfersTab rows={virements.data ?? []} loading={virements.isLoading} lang={lang} onOpen={(v) => setSide({ kind: 'virement', v })} />
            )
          )}
        </>
      )}

      <AccountDrawer open={side?.kind === 'account'} onOpenChange={(o) => !o && close()} compte={side?.kind === 'account' ? side.compte : null}
        comptes={list} role={role} />

      <Drawer open={side?.kind === 'transfer'} onOpenChange={(o) => !o && close()} title={t('acct.tr.new')} width="max-w-2xl">
        {side?.kind === 'transfer' && <TransferForm comptes={list} onDone={close} />}
      </Drawer>

      <Drawer open={side?.kind === 'virement'} onOpenChange={(o) => !o && close()} title={side?.kind === 'virement' ? t('acct.tr.detailTitle', { numero: side.v.numero }) : ''} width="max-w-2xl">
        {side?.kind === 'virement' && <TransferDetail v={side.v} canChief={canChief} onClose={close} />}
      </Drawer>
    </div>
  )
}
