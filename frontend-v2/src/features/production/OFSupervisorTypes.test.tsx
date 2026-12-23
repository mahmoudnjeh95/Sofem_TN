import { waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { mockApi, renderWithProviders } from '../../test/mockApi'
import { OF_DETAIL, OF_DOCS } from './ofFixtures'
import { OFDetailPage } from './OFDetailPage'

afterEach(() => vi.unstubAllGlobals())
test('a supervisor, who may add an operation, gets the list of operation types', async () => {
  localStorage.clear(); localStorage.setItem('token', 't'); localStorage.setItem('role', 'SUPERVISOR')
  const calls = mockApi({ 'GET /api/of/7': OF_DETAIL, 'GET /api/of/7/documents': OF_DOCS, 'GET /api/materiaux': [], 'GET /api/machines': [], 'GET /api/operateurs': [], 'GET /api/operation-types': [{ id: 1, nom: 'Tournage' }] })
  renderWithProviders(<Routes><Route path="/production/work-orders/:id" element={<OFDetailPage />} /></Routes>, '/production/work-orders/7')
  await waitFor(() => expect(calls.some((c) => c.path === '/api/operation-types')).toBe(true))
})
