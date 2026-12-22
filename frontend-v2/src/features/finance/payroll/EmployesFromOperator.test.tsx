import { screen, within } from '@testing-library/react'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { EmployesTab } from './EmployesTab'

afterEach(() => vi.unstubAllGlobals())

test('arriving from a new operator opens their employee record already filled in', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  mockApi({ 'GET /api/operateurs': [{ id: 9, nom: 'Ben Ali', prenom: 'Sami' }], 'GET /api/paie/employes': [], 'GET /api/paie/banques': { banques: [] } })
  renderWithProviders(<EmployesTab />, '/people/employees?operateur=9')
  const d = within(await screen.findByRole('dialog'))
  expect(d.getByDisplayValue('Ben Ali')).toBeInTheDocument()
  expect(d.getByDisplayValue('Sami')).toBeInTheDocument()
})
