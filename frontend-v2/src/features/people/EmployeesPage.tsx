import { useT } from '../../i18n'
import { PageHeader } from '../../components/PageHeader'
import { EmployesTab } from '../finance/payroll/EmployesTab'

/** Personnel › Employés: employee records (matricule, salary base, linked operator). Salaries stay in Finance › Paie. */
export function EmployeesPage() {
  const { t } = useT()
  return (
    <div>
      <PageHeader title={t('nav.i.employees')} />
      <EmployesTab />
    </div>
  )
}
