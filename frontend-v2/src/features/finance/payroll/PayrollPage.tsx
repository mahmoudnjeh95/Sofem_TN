import { useState } from 'react'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { TABS } from './api'
import { AvancesTab } from './AvancesTab'
import { EmployesTab } from './EmployesTab'
import { SalairesTab } from './SalairesTab'

export function PayrollPage() {
  const { t } = useT()
  const [tab, setTab] = useState<(typeof TABS)[number]>('salaires')
  return (
    <div>
      <PageHeader title={t('nav.i.payroll')} />
      <div role="tablist" className="mb-5 flex gap-1 border-b border-line">
        {TABS.map((k) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2 font-medium ${tab === k ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg'}`}>{t(`pay.tab.${k}`)}</button>
        ))}
      </div>
      {tab === 'salaires' && <SalairesTab />}
      {tab === 'employes' && <EmployesTab />}
      {tab === 'avances' && <AvancesTab />}
    </div>
  )
}
