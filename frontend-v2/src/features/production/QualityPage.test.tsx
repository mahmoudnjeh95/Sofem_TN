import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { QualityPage } from './QualityPage'

const CQS = [
  { id: 1, cq_numero: 'CQ-2026-0001', of_id: 7, of_numero: 'OF-7', produit_nom: 'Axe', type_controle: 'FINAL', operateur_id: 1, operateur_nom: 'Trabelsi', operateur_prenom: 'Sami', date_control: '2026-11-20', statut: 'NON_CONFORME', 'quantite_controlée': 10, quantite_conforme: 8, quantite_rebut: 2 },
  { id: 2, cq_numero: 'CQ-2026-0002', of_id: null, type_controle: 'RECEPTION', date_control: '2026-11-21', statut: 'CONFORME', 'quantite_controlée': 5, quantite_conforme: 5, quantite_rebut: 0 },
]
const base = { 'GET /api/qualite/controles': CQS, 'GET /api/qualite/stats': { total_controles: 2, conformes: 1, taux_conformite: 50, nc_ouvertes: 3, nc_critiques: 1, nc_by_severite: [] }, 'GET /api/of': [{ id: 7, numero: 'OF-7', produit_nom: 'Axe', statut: 'IN_PROGRESS' }, { id: 8, numero: 'OF-8', produit_nom: 'Bague', statut: 'APPROVED' }], 'GET /api/operateurs': [{ id: 1, nom: 'Trabelsi', prenom: 'Sami', role: 'OPERATEUR' }] }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('lists checks with status and the headline figures', async () => {
  mockApi(base)
  renderWithProviders(<QualityPage />)
  expect(await screen.findByText('CQ-2026-0001')).toBeInTheDocument()
  expect(screen.getByText('Non conforme')).toBeInTheDocument()
  expect(await screen.findByTestId('kpi-rate')).toHaveTextContent('50')
})
test('a new check posts the exact body; scrap is computed from checked minus conforming', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/qualite/controles': { id: 3 } })
  renderWithProviders(<QualityPage />)
  await screen.findByText('CQ-2026-0001')
  await u.click(screen.getByRole('button', { name: 'Nouveau contrôle' }))
  await u.click(dlg().getByLabelText('Ordre de fabrication'))
  await u.click(await screen.findByRole('option', { name: /OF-8/ }))
  await u.type(dlg().getByLabelText('Quantité contrôlée'), '20')
  await u.type(dlg().getByLabelText('Quantité conforme'), '17')
  expect(dlg().getByLabelText('Quantité rebutée')).toHaveValue('3')
  expect(dlg().getByLabelText('Statut')).toHaveValue('Non conforme')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  const b = calls.find((c) => c.method === 'POST')!.body
  expect(b).toMatchObject({ of_id: 8, type_controle: 'FINAL', statut: 'NON_CONFORME', quantite_controlee: 20, quantite_conforme: 17, quantite_rebut: 3 })
  expect(b.date_controle).toMatch(/^\d{4}-\d{2}-\d{2}$/)
})
test('conforming plus scrap above the checked quantity is refused locally', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  renderWithProviders(<QualityPage />)
  await screen.findByText('CQ-2026-0001')
  await u.click(screen.getByRole('button', { name: 'Nouveau contrôle' }))
  await u.type(dlg().getByLabelText('Quantité contrôlée'), '10')
  await u.type(dlg().getByLabelText('Quantité conforme'), '8')
  await u.clear(dlg().getByLabelText('Quantité rebutée'))
  await u.type(dlg().getByLabelText('Quantité rebutée'), '5')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Conforme + rebut dépasse la quantité contrôlée.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})
test('editing sends only the editable fields', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/qualite/controles/1': { message: 'ok' } })
  renderWithProviders(<QualityPage />)
  await u.click(await screen.findByText('CQ-2026-0001'))
  await u.click(dlg().getByLabelText('Statut'))
  await u.click(await screen.findByRole('option', { name: 'Conforme' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ statut: 'CONFORME', quantite_controlee: 10, quantite_conforme: 8, quantite_rebut: 2 })
})
test('a non-conforming check offers to report a non-conformity', async () => {
  const u = userEvent.setup()
  mockApi(base)
  renderWithProviders(<QualityPage />)
  await u.click(await screen.findByText('CQ-2026-0001'))
  expect(await dlg().findByRole('link', { name: 'Déclarer une non-conformité' })).toHaveAttribute('href', expect.stringContaining('cq=1'))
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/qualite/controles': () => fail(403, 'Accès refusé') })
  renderWithProviders(<QualityPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})
