import { waitFor } from '@testing-library/react'
import { mockApi, renderWithProviders } from '../../test/mockApi'
import { DevisListPage } from './DevisListPage'

afterEach(() => vi.unstubAllGlobals())

test('a link with a status asks the server for that status straight away', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  const calls = mockApi({ 'GET /api/devis': [] })
  renderWithProviders(<DevisListPage />, '/sales/quotes?statut=ENVOYE')
  await waitFor(() => expect(JSON.stringify(calls)).toContain('statut=ENVOYE'))
})
