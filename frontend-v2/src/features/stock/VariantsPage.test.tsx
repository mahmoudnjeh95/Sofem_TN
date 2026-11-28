import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { MATERIAUX } from '../achats/bcFixtures'
import { VariantsPage } from './VariantsPage'

const ALL = [
  { id: 1, code: 'AX-1', nom: 'Axe', characteristics: [{ id: 10, produit_id: 1, code: 'COULEUR', label: 'Couleur', required: true, values: [{ id: 100, value: 'ROUGE', label: 'Rouge', price_delta: 5, materiau_id: null, materiau_qty: 0 }, { id: 101, value: 'BLEU', label: 'Bleu', price_delta: 0, materiau_id: 3, materiau_qty: 0.5 }] }] },
  { id: 2, code: 'BG-1', nom: 'Bague', characteristics: [] },
]
const base = { 'GET /api/variants/all': ALL, 'GET /api/materiaux': MATERIAUX }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
async function pick(u: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await u.click(await screen.findByLabelText('Produit'))
  await u.click(await screen.findByRole('option', { name }))
}

test('asks to pick a product, then shows its characteristics and values', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<VariantsPage />)
  expect(await screen.findByText('Choisissez un produit pour gérer ses options.')).toBeInTheDocument()
  await pick(u, /Axe/)
  expect((await screen.findAllByText('Couleur')).length).toBeGreaterThan(0)
  expect(screen.getByText('Rouge')).toBeInTheDocument()
  expect(screen.getByText('Bleu')).toBeInTheDocument()
})
test('a product with no options says so', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<VariantsPage />)
  await pick(u, /Bague/)
  expect(await screen.findByText('Ce produit n’a pas encore d’options.')).toBeInTheDocument()
})
test('adds a characteristic with the exact body; code is required', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/variants/characteristics': { id: 11 } })
  renderWithProviders(<VariantsPage />)
  await pick(u, /Bague/)
  await u.click(await screen.findByRole('button', { name: 'Ajouter' }))
  expect(await screen.findByText('Le code est requis.')).toBeInTheDocument()
  await u.type(screen.getByLabelText('Code (ex. COULEUR)'), 'taille')
  await u.type(screen.getByLabelText('Libellé'), 'Taille')
  await u.click(screen.getByLabelText('Obligatoire'))
  await u.click(screen.getByRole('button', { name: 'Ajouter' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ produit_id: 2, code: 'TAILLE', label: 'Taille', required: false })
})
test('adds a value with price supplement and extra material', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/variants/values': { id: 102 } })
  renderWithProviders(<VariantsPage />)
  await pick(u, /Axe/)
  const card = within(await screen.findByRole('region', { name: 'Couleur' }))
  await u.type(card.getByLabelText('Valeur'), 'vert')
  await u.type(card.getByLabelText('Libellé de la valeur'), 'Vert')
  await u.type(card.getByLabelText('Supplément de prix'), '2.5')
  await u.click(card.getByLabelText('Matière ajoutée'))
  await u.click(await screen.findByRole('option', { name: /Tôle/ }))
  await u.type(card.getByLabelText('Quantité de matière'), '1')
  await u.click(card.getByRole('button', { name: 'Ajouter la valeur' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ characteristic_id: 10, value: 'VERT', label: 'Vert', price_delta: 2.5, materiau_id: 2, materiau_qty: 1 })
})
test('deleting a value or a characteristic asks for confirmation first', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'DELETE /api/variants/values/100': { ok: true }, 'DELETE /api/variants/characteristics/10': { ok: true } })
  renderWithProviders(<VariantsPage />)
  await pick(u, /Axe/)
  await u.click((await screen.findAllByRole('button', { name: 'Supprimer la valeur' }))[0])
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.click(screen.getByRole('button', { name: 'Confirmer' }))
  await waitFor(() => expect(calls.some((c) => c.path.endsWith('/values/100'))).toBe(true))
  await u.click(await screen.findByRole('button', { name: 'Supprimer la caractéristique' }))
  await u.click(screen.getByRole('button', { name: 'Confirmer' }))
  await waitFor(() => expect(calls.some((c) => c.path.endsWith('/characteristics/10'))).toBe(true))
})
test('a server error on add is shown', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/variants/characteristics': () => fail(400, 'Caractéristique TAILLE existe déjà') })
  renderWithProviders(<VariantsPage />)
  await pick(u, /Bague/)
  await u.type(await screen.findByLabelText('Code (ex. COULEUR)'), 'taille')
  await u.click(screen.getByRole('button', { name: 'Ajouter' }))
  expect(await screen.findByText('Caractéristique TAILLE existe déjà')).toBeInTheDocument()
})
test('the tester resolves a configuration to its variant key, supplement and extra material', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/variants/configure': { variant_key: 'COULEUR=BLEU', price_delta: 0, bom_extra: [{ materiau_id: 3, quantity: 0.5 }], pricing: { unit_price: 119.5 } } })
  renderWithProviders(<VariantsPage />)
  await pick(u, /Axe/)
  const box = within(await screen.findByRole('region', { name: 'Tester une configuration' }))
  await u.click(box.getByLabelText('Couleur'))
  await u.click(await screen.findByRole('option', { name: 'Bleu' }))
  await u.type(box.getByLabelText('Prix de base (facultatif)'), '120')
  await u.click(box.getByRole('button', { name: 'Calculer' }))
  expect(await box.findByText('COULEUR=BLEU')).toBeInTheDocument()
  expect(box.getByText(/Bronze CuSn8/)).toBeInTheDocument()
  expect(box.getByText(/119/)).toBeInTheDocument()
  expect(calls.find((c) => c.path.endsWith('/configure'))!.body).toEqual({ produit_id: 1, selections: { COULEUR: 'BLEU' }, base_price: 120 })
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/variants/all': () => fail(403, 'Accès refusé') })
  renderWithProviders(<VariantsPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
