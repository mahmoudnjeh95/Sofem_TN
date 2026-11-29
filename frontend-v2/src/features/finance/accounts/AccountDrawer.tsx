import { useState } from 'react'
import { useT } from '../../../i18n'
import { Drawer } from '../../../components/Drawer'
import { AccountForm } from './AccountForm'
import { CashCounts } from './CashCounts'
import { CHIEF_ROLES, FIN_ROLES, fmtDay, tnd, useBanques, type Banque, type Compte } from './api'
import { Ledger } from './Ledger'
import { Reconciliation } from './Reconciliation'

type Tab = 'info' | 'journal' | 'counts' | 'reconcile'

type Props = { open: boolean; onOpenChange: (o: boolean) => void; compte: Compte | null; comptes: Compte[]; role: string }

/** Side panel for one account (or a new one when `compte` is null): details, journal, cash counts or bank reconciliation. */
export function AccountDrawer({ open, onOpenChange, compte, comptes, role }: Props) {
  const { t } = useT()
  const canChief = CHIEF_ROLES.includes(role)
  const canFin = FIN_ROLES.includes(role)
  const banques = useBanques(open && canFin)
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title={compte ? compte.nom : t('acct.form.new')} width="max-w-4xl">
      {open && (compte ? (
        <AccountBody key={compte.id} compte={compte} comptes={comptes} canChief={canChief} canFin={canFin} banques={banques.data ?? []} onClose={() => onOpenChange(false)} />
      ) : (
        <AccountForm compte={null} banques={banques.data ?? []} canEdit={canChief} onDone={() => onOpenChange(false)} />
      ))}
    </Drawer>
  )
}

function AccountBody({ compte, comptes, canChief, canFin, banques, onClose }: {
  compte: Compte; comptes: Compte[]; canChief: boolean; canFin: boolean; banques: Banque[]; onClose: () => void
}) {
  const { t, i18n } = useT()
  const lang = i18n.language
  const [tab, setTab] = useState<Tab>(canFin ? 'journal' : 'info')
  const tabs: { k: Tab; label: string }[] = [
    ...(canFin ? [{ k: 'journal' as Tab, label: t('acct.tab.journal') }] : []),
    ...(canFin && compte.type === 'CAISSE' ? [{ k: 'counts' as Tab, label: t('acct.tab.counts') }] : []),
    ...(canFin && compte.type === 'BANQUE' ? [{ k: 'reconcile' as Tab, label: t('acct.tab.reconcile') }] : []),
    { k: 'info', label: t('acct.tab.info') },
  ]
  return (
    <div className="space-y-5">
      <section className="grid gap-4 rounded-xl border border-line bg-surface-2 p-4 sm:grid-cols-3">
        <div>
          <p className="text-sm text-muted">{t('acct.summary.balance')}</p>
          <p className={`num text-2xl font-semibold ${Number(compte.solde) < 0 ? 'text-danger' : ''}`}>{tnd(compte.solde, lang)}</p>
        </div>
        <div className="text-sm">
          <p className="text-muted">{t(`acct.type.${compte.type}`)}{compte.banque_nom ? ` · ${compte.banque_nom}` : ''}</p>
          <p className="num text-muted">{compte.rib ?? ''}</p>
        </div>
        <div className="text-sm">
          <p className="text-muted">{t('acct.summary.opening', { date: fmtDay(compte.date_ouverture), amount: tnd(compte.solde_initial, lang) })}</p>
          <p className="text-muted">{compte.type === 'CAISSE'
            ? (compte.dernier_arrete ? t('acct.summary.lastCount', { date: fmtDay(compte.dernier_arrete) }) : t('acct.summary.noCount'))
            : `${t('acct.colUnmatched')} : ${compte.non_rapproches}`}</p>
        </div>
      </section>

      <div role="tablist" aria-label={compte.nom} className="flex flex-wrap gap-1 border-b border-line">
        {tabs.map((x) => (
          <button key={x.k} type="button" role="tab" aria-selected={tab === x.k} onClick={() => setTab(x.k)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === x.k ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg'}`}>
            {x.label}
          </button>
        ))}
      </div>

      {tab === 'info' && <AccountForm compte={compte} banques={banques} canEdit={canChief} onDone={onClose} />}
      {tab === 'journal' && <Ledger compte={compte} comptes={comptes} canChief={canChief} />}
      {tab === 'counts' && <CashCounts compte={compte} />}
      {tab === 'reconcile' && <Reconciliation compte={compte} canChief={canChief} />}
    </div>
  )
}
