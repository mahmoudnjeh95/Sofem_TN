import { useState } from 'react'
import { Link } from 'react-router-dom'
import { IdCard } from 'lucide-react'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { TABS } from './api'
import { AvancesTab } from './AvancesTab'
import { SalairesTab } from './SalairesTab'
import { AttestationsTab, DocumentsTab, VirementsTab } from './DocumentsTabs'

export function PayrollPage() {
  const { t } = useT()
  const [tab, setTab] = useState<(typeof TABS)[number]>('salaires')
  return (
    <div>
      <PageHeader title={t('nav.i.payroll')} actions={
        <Link to="/people/employees" className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 font-medium hover:border-accent hover:text-accent"><IdCard size={16} aria-hidden />{t('pay.manageEmployees')}</Link>
      } />
      <div role="tablist" className="mb-5 flex gap-1 border-b border-line">
        {TABS.map((k) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2 font-medium ${tab === k ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg'}`}>{t(`pay.tab.${k}`)}</button>
        ))}
      </div>
      {tab === 'salaires' && <SalairesTab />}
      {tab === 'avances' && <AvancesTab />}
      {tab === 'documents' && <DocumentsTab />}
      {tab === 'virements' && <VirementsTab />}
      {tab === 'attestations' && <AttestationsTab />}
    </div>
  )
}
