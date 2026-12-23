import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect } from 'react'
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FOURNISSEURS, MATERIAUX } from './bcFixtures'
import { RFQFormPage } from './RFQFormPage'

const base = { 'GET /api/fournisseurs': FOURNISSEURS, 'GET /api/materiaux': MATERIAUX }
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/purchasing/rfq/new" element={<RFQFormPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/purchasing/rfq/new')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const row = () => screen.getAllByRole('row')[1]
async function pickItem(u: ReturnType<typeof userEvent.setup>, text: string) {
  await u.click(within(row()).getByLabelText('Article'))
  await u.keyboard(text)
  await u.click(await screen.findByRole('option', { name: new RegExp(text, 'i') }))
}

test('suppliers are ticked from a filterable list and counted', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByRole('checkbox', { name: /Aciers du Sahel/ })
  await u.click(screen.getByRole('checkbox', { name: /Aciers du Sahel/ }))
  expect(screen.getByText('1 fournisseur sélectionné')).toBeInTheDocument()
  await u.type(screen.getByPlaceholderText('Filtrer les fournisseurs…'), 'bronze')
  expect(screen.queryByRole('checkbox', { name: /Aciers du Sahel/ })).toBeNull()
  expect(screen.getByRole('checkbox', { name: /Bronze Import/ })).toBeInTheDocument()
})
test('choosing an item fills the description and unit and ticks the supplier linked to that item', async () => {
  const u = userEvent.setup()
  mockApi(base)
  mount()
  await screen.findByRole('checkbox', { name: /Aciers du Sahel/ })
  await pickItem(u, 'Tôle')
  expect(within(row()).getByLabelText('Désignation')).toHaveValue('Tôle acier S355')
  expect(within(row()).getByText('m²')).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: /Aciers du Sahel/ })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /Bronze Import/ })).not.toBeChecked()
})
test('creates the request with the exact body and opens the comparison', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/achats/demandes-prix': { id: 8 } })
  mount()
  await screen.findByRole('checkbox', { name: /Aciers du Sahel/ })
  await u.type(screen.getByLabelText('Objet'), 'Acier S355')
  await u.type(screen.getByLabelText('Date limite de réponse'), '2026-12-10')
  await pickItem(u, 'Tôle')
  await u.clear(within(row()).getByLabelText('Quantité'))
  await u.type(within(row()).getByLabelText('Quantité'), '20')
  await u.click(screen.getByRole('checkbox', { name: /Bronze Import/ }))
  await u.click(screen.getByRole('button', { name: 'Créer la demande de prix' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/purchasing/rfq/8'))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
    objet: 'Acier S355', date_limite: '2026-12-10', fournisseur_ids: [3, 4],
    lignes: [{ materiau_id: 2, description: 'Tôle acier S355', quantite: 20, unite: 'm²' }],
  })
})
test('at least one supplier and one described line are required', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  mount()
  await screen.findByRole('checkbox', { name: /Aciers du Sahel/ })
  await u.click(screen.getByRole('button', { name: 'Créer la demande de prix' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez au moins un fournisseur.')
  await u.click(screen.getByRole('checkbox', { name: /Aciers du Sahel/ }))
  await u.click(screen.getByRole('button', { name: 'Créer la demande de prix' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Ajoutez au moins une ligne')
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('the server message is shown when saving fails', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/achats/demandes-prix': () => fail(404, 'Fournisseur introuvable') })
  mount()
  await screen.findByRole('checkbox', { name: /Aciers du Sahel/ })
  await u.click(screen.getByRole('checkbox', { name: /Aciers du Sahel/ }))
  await u.type(within(row()).getByLabelText('Désignation'), 'Visserie')
  await u.click(screen.getByRole('button', { name: 'Créer la demande de prix' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Fournisseur introuvable')
})

test('while suppliers are loading the list says so instead of looking empty', async () => {
  let release: (v: unknown) => void = () => {}
  mockApi({ ...base, 'GET /api/fournisseurs': () => new Promise((r) => { release = r }) })
  mount()
  expect(await screen.findByText('Chargement…')).toBeInTheDocument()
  release(FOURNISSEURS)
  expect(await screen.findByRole('checkbox', { name: /Aciers du Sahel/ })).toBeInTheDocument()
  expect(screen.queryByText('Chargement…')).toBeNull()
})

function GoWithState({ state }: { state: unknown }) {
  const navigate = useNavigate()
  useEffect(() => { navigate('/purchasing/rfq/new', { state }) }, [navigate, state])
  return null
}
test('coming from a purchase request, the first line and the subject are prefilled', async () => {
  mockApi(base)
  const state = { fromDA: { materiau_id: 2, description: 'Tôle acier S355', quantite: 30, unite: 'm²', objet: 'DA-2026-001' } }
  renderWithProviders(<Routes><Route path="/" element={<GoWithState state={state} />} /><Route path="/purchasing/rfq/new" element={<RFQFormPage />} /></Routes>)
  await screen.findByRole('checkbox', { name: /Aciers du Sahel/ })
  expect(within(row()).getByLabelText('Désignation')).toHaveValue('Tôle acier S355')
  expect(within(row()).getByLabelText('Quantité')).toHaveValue('30')
})
test('a line coming from a purchase request says which one, a line added by hand does not', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/achats/demandes-prix': { id: 5 } })
  const state = { fromDAs: [{ da_id: 11, materiau_id: 2, description: 'Tôle acier S355', quantite: 30, unite: 'm²', objet: 'DA-2026-001' }] }
  renderWithProviders(<Routes><Route path="/" element={<GoWithState state={state} />} /><Route path="/purchasing/rfq/new" element={<RFQFormPage />} /></Routes>)
  await u.click(await screen.findByRole('button', { name: /Ajouter une ligne/ }))
  await u.type(within(screen.getAllByRole('row')[2]).getByLabelText('Désignation'), 'Visserie')
  const sup = await screen.findByRole('checkbox', { name: /Aciers du Sahel/ })
  if (!(sup as HTMLInputElement).checked) await u.click(sup)
  await u.click(screen.getByRole('button', { name: 'Créer la demande de prix' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  const lignes = calls.find((c) => c.method === 'POST')!.body.lignes
  expect(lignes[0]).toMatchObject({ da_id: 11, materiau_id: 2 })
  expect(lignes[1]).not.toHaveProperty('da_id')
})
