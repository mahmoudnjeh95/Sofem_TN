import { useT } from '../../i18n'
import { EmployesTab } from '../finance/payroll/EmployesTab'

/** Personnel › Employés: employee records (matricule, salary base, linked operator). Salaries stay in Finance › Paie. */
export function EmployeesPage() {
  const { t } = useT()
  return (
    <div>
      <EmployesTab title={t('nav.i.employees')} />
    </div>
  )
}
