import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FOURNISSEURS, MATERIAUX } from './bcFixtures'
import { MRP, MRP_ALL } from './mrpFixtures'
import { MRPPage } from './MRPPage'

const base = { 'GET /api/mrp/run': MRP, 'GET /api/materiaux': MATERIAUX, 'GET /api/fournisseurs': FOURNISSEURS }
beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN') })
afterEach(() => vi.unstubAllGlobals())
const row = (i: number) => screen.getAllByRole('row')[i]

test('shows the plan: stock, reserved, incoming, net and the suggested quantity, with a summary', async () => {
  mockApi(base)
  renderWithProviders(<MRPPage />)
  expect(await screen.findByText('Tôle acier S355')).toBeInTheDocument()
  expect(screen.getByText('2 articles à réapprovisionner sur 9')).toBeInTheDocument()
  expect(within(row(1)).getByText('-13')).toBeInTheDocument()
  expect(within(row(1)).getByLabelText('Quantité à commander')).toHaveValue('40')
})
test('every suggestion starts ticked and the supplier already linked to the item is preselected', async () => {
  mockApi(base)
  renderWithProviders(<MRPPage />)
  await screen.findByText('Tôle acier S355')
  expect(screen.getByRole('checkbox', { name: 'Inclure Tôle acier S355' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Inclure Bronze CuSn8' })).toBeChecked()
  expect(within(row(1)).getByLabelText('Fournisseur')).toHaveValue('Aciers du Sahel')
  expect(within(row(2)).getByLabelText('Fournisseur')).toHaveValue('Bronze Import')
  expect(screen.getByRole('button', { name: 'Créer les demandes d’achat (2)' })).toBeInTheDocument()
})
test('showing sufficient items asks the server for them and gives them no quantity or checkbox', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'GET /api/mrp/run': (c: { url: string }) => (c.url.includes('include_ok=true') ? MRP_ALL : MRP) })
  renderWithProviders(<MRPPage />)
  await screen.findByText('Tôle acier S355')
  await u.click(screen.getByRole('checkbox', { name: 'Afficher aussi les articles suffisants' }))
  expect(await screen.findByText('Visserie M12')).toBeInTheDocument()
  expect(calls.some((c) => c.url.includes('include_ok=true'))).toBe(true)
  expect(screen.queryByRole('checkbox', { name: 'Inclure Visserie M12' })).toBeNull()
})
test('creates the ticked lines in one call with edited quantities and chosen suppliers', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/mrp/create-da-bulk': { created: 1, das: [{ id: 9, numero: 'DA-2026-009', materiau_id: 2, quantite: 50 }] } })
  renderWithProviders(<MRPPage />)
  await screen.findByText('Tôle acier S355')
  const q = within(row(1)).getByLabelText('Quantité à commander')
  await u.clear(q)
  await u.type(q, '50')
  await u.click(screen.getByRole('checkbox', { name: 'Inclure Bronze CuSn8' }))
  await u.click(screen.getByRole('button', { name: 'Créer les demandes d’achat (1)' }))
  expect(await screen.findByRole('status')).toHaveTextContent('1 demande d’achat créée')
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ lines: [{ materiau_id: 2, quantite: 50, fournisseur_id: 3 }] })
  expect(screen.getByRole('link', { name: 'Voir les demandes d’achat' })).toHaveAttribute('href', '/purchasing/requests')
})
test('a supplier can be changed or cleared per line', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/mrp/create-da-bulk': { created: 2, das: [] } })
  renderWithProviders(<MRPPage />)
  await screen.findByText('Tôle acier S355')
  await u.click(within(row(1)).getByLabelText('Fournisseur'))
  await u.click(screen.getByRole('option', { name: 'Bronze Import' }))
  await u.click(screen.getByRole('button', { name: 'Créer les demandes d’achat (2)' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body.lines[0]).toEqual({ materiau_id: 2, quantite: 40, fournisseur_id: 4 })
})
test('with nothing ticked nothing is sent and the user is told', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  renderWithProviders(<MRPPage />)
  await screen.findByText('Tôle acier S355')
  await u.click(screen.getByRole('checkbox', { name: 'Inclure Tôle acier S355' }))
  await u.click(screen.getByRole('checkbox', { name: 'Inclure Bronze CuSn8' }))
  await u.click(screen.getByRole('button', { name: 'Créer les demandes d’achat (0)' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Cochez au moins une ligne')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('lines the server skipped are reported instead of silently counted as created', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/mrp/create-da-bulk': { created: 1, das: [{ id: 9, numero: 'DA-2026-009' }] } })
  renderWithProviders(<MRPPage />)
  await screen.findByText('Tôle acier S355')
  await u.click(screen.getByRole('button', { name: 'Créer les demandes d’achat (2)' }))
  expect(await screen.findByRole('status')).toHaveTextContent('1 demande d’achat créée')
  expect(screen.getByText('1 ligne ignorée par le serveur.')).toBeInTheDocument()
})
test('a server error is shown', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/mrp/create-da-bulk': () => fail(403, 'Accès refusé') })
  renderWithProviders(<MRPPage />)
  await screen.findByText('Tôle acier S355')
  await u.click(screen.getByRole('button', { name: 'Créer les demandes d’achat (2)' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Accès refusé')
})
test('when every item is sufficient the page says so', async () => {
  mockApi({ ...base, 'GET /api/mrp/run': { rows: [], nb_suggestions: 0, total_materials: 9 } })
  renderWithProviders(<MRPPage />)
  expect(await screen.findByText('Aucun article à réapprovisionner : tout est au-dessus du point de commande.')).toBeInTheDocument()
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/mrp/run': () => fail(403, 'Accès refusé') })
  renderWithProviders(<MRPPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
