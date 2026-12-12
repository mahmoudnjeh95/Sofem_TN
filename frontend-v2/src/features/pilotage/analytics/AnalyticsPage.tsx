import { useSearchParams } from 'react-router-dom'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { getSession } from '../../../lib/api'
import { AchatsTab } from './AchatsTab'
import { AlertsTab } from './AlertsTab'
import { BusinessTab } from './BusinessTab'
import { CashflowTab } from './CashflowTab'
import { FournisseursTab } from './FournisseursTab'
import { MateriauxTab } from './MateriauxTab'
import { OeeTab } from './OeeTab'
import { OperateursTab } from './OperateursTab'
import { ProductionTab } from './ProductionTab'
import { QualiteTab } from './QualiteTab'
import { StockTab } from './StockTab'

// Role gates mirror backend/routes/analytics.py (operators read none of these).
const PRODUCTION_ROLES = ['ADMIN', 'MANAGER', 'FINANCE', 'QUALITY_MANAGER']
const ACHATS_ROLES = ['ADMIN', 'MANAGER', 'FINANCE', 'WAREHOUSE_MANAGER']
const MONEY_ROLES = ['ADMIN', 'MANAGER', 'FINANCE']
const SUPPLIER_ROLES = ['ADMIN', 'MANAGER', 'FINANCE', 'WAREHOUSE_MANAGER']
const PAY_ROLES = ['ADMIN', 'MANAGER', 'FINANCE', 'CHEF_ATELIER']
const COST_ROLES = ['ADMIN', 'MANAGER', 'FINANCE', 'WAREHOUSE_MANAGER', 'CHEF_ATELIER']
const OFFICE_ROLES = ['ADMIN', 'MANAGER', 'FINANCE', 'CHEF_ATELIER', 'WAREHOUSE_MANAGER', 'QUALITY_MANAGER', 'SUPERVISOR']
const TABS = [
  { id: 'business', Comp: BusinessTab, roles: MONEY_ROLES },
  { id: 'production', Comp: ProductionTab, roles: PRODUCTION_ROLES },
  { id: 'achats', Comp: AchatsTab, roles: ACHATS_ROLES },
  { id: 'stock', Comp: StockTab, roles: OFFICE_ROLES },
  { id: 'fournisseurs', Comp: FournisseursTab, roles: SUPPLIER_ROLES },
  { id: 'qualite', Comp: QualiteTab, roles: OFFICE_ROLES },
  { id: 'operateurs', Comp: OperateursTab, roles: PAY_ROLES },
  { id: 'cashflow', Comp: CashflowTab, roles: MONEY_ROLES },
  { id: 'oee', Comp: OeeTab, roles: OFFICE_ROLES },
  { id: 'materiaux', Comp: MateriauxTab, roles: COST_ROLES },
  { id: 'alerts', Comp: AlertsTab, roles: OFFICE_ROLES },
] as const

export function AnalyticsPage() {
  const { t } = useT()
  const [params, setParams] = useSearchParams()
  const role = getSession()?.role ?? ''
  const tabs = TABS.filter((x) => !('roles' in x) || (x.roles as string[]).includes(role))
  const current = tabs.find((x) => x.id === params.get('tab')) ?? tabs[0]
  const select = (id: string) => setParams(id === tabs[0].id ? {} : { tab: id }, { replace: true })
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null
    if (next === null) return
    e.preventDefault()
    const target = tabs[(next + tabs.length) % tabs.length]
    select(target.id)
    document.getElementById(`ana-tab-${target.id}`)?.focus()
  }
  if (!current) return <div><PageHeader title={t('nav.i.analytics')} subtitle={t('ana.subtitle')} /><p className="text-muted">{t('ana.noAccess')}</p></div>
  const Comp = current.Comp

  return (
    <div>
      <PageHeader title={t('nav.i.analytics')} subtitle={t('ana.subtitle')} />
      <div role="tablist" aria-label={t('ana.tabs')} className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((x, i) => {
          const on = x.id === current.id
          return (
            <button key={x.id} id={`ana-tab-${x.id}`} role="tab" type="button" aria-selected={on} aria-controls="ana-panel" tabIndex={on ? 0 : -1}
              onClick={() => select(x.id)} onKeyDown={(e) => onKey(e, i)}
              className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-4 py-2.5 font-medium ${on ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg'}`}>
              {t(`ana.tab.${x.id}`)}
            </button>
          )
        })}
      </div>
      <div id="ana-panel" role="tabpanel" aria-labelledby={`ana-tab-${current.id}`}><Comp key={current.id} /></div>
    </div>
  )
}
