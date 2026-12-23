import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../test/mockApi'
import { PurchaseRequestsPage } from './PurchaseRequestsPage'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

test('several requests are approved at once and a refused one is named', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  const u = userEvent.setup()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const da = (id: number) => ({ id, da_numero: `DA-${id}`, description: 'Tôle', quantite: 5, unite: 'kg', urgence: 'NORMAL', statut: 'PENDING', fournisseur_nom: id === 1 ? 'Aciers du Sud' : null })
  const calls = mockApi({ 'GET /api/achats/da': [da(1), da(2)], 'GET /api/materiaux': [], 'GET /api/fournisseurs': [], 'POST /api/achats/da/bulk-approve': { results: [{ id: 1, ok: true, bc_numero: 'BC-9' }, { id: 2, ok: false, error: 'Aucun fournisseur' }] } })
  renderWithProviders(<PurchaseRequestsPage />)
  expect(await screen.findByText('Aciers du Sud')).toBeInTheDocument()
  await u.click(await screen.findByRole('checkbox', { name: 'Tout sélectionner' }))
  expect(screen.getByRole('button', { name: 'Demander les prix (2)' })).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Approuver la sélection (2)' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ ids: [1, 2], grouper: true }]))
  expect(await screen.findByText(/DA-2.*Aucun fournisseur/)).toBeInTheDocument()
})
