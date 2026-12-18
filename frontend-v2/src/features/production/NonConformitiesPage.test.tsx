import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { NonConformitiesPage } from './NonConformitiesPage'

const NCS = [
  { id: 1, nc_numero: 'NC-2026-0001', type_defaut: 'Dimension hors tolérance', description: 'Ø trop grand', gravite: 'MAJEURE', statut: 'OUVERTE', of_id: 7, of_numero: 'OF-7', cq_id: 1, cq_numero: 'CQ-2026-0001', responsable_id: 1, responsable_nom: 'Trabelsi', responsable_prenom: 'Sami', detected_at: '2026-11-10T08:00:00', sla_age_days: 12, sla_target_days: 7, sla_overdue: true, action_corrective: null },
  { id: 2, nc_numero: 'NC-2026-0002', type_defaut: 'Aspect', gravite: 'MINEURE', statut: 'EN_COURS', detected_at: '2026-11-25T08:00:00', sla_age_days: 2, sla_target_days: 14, sla_overdue: false, action_corrective: 'Reprise' },
]
const TL = [{ id: 1, timestamp_utc: '2026-11-11T09:00:00', user_nom: 'Admin', changes_summary: 'NC NC-2026-0001 créée' }]
const base = { 'GET /api/qualite/nc': NCS, 'GET /api/qualite/nc/1/timeline': TL, 'GET /api/qualite/nc/2/timeline': [], 'GET /api/of': [{ id: 7, numero: 'OF-7', produit_nom: 'Axe' }], 'GET /api/qualite/controles': [{ id: 1, cq_numero: 'CQ-2026-0001' }], 'GET /api/operateurs': [{ id: 1, nom: 'Trabelsi', prenom: 'Sami', role: 'OPERATEUR' }] }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('lists non-conformities with severity, status and a late flag', async () => {
  mockApi(base)
  renderWithProviders(<NonConformitiesPage />)
  expect(await screen.findByText('NC-2026-0001')).toBeInTheDocument()
  expect(screen.getByText('Majeure')).toBeInTheDocument()
  expect(screen.getByText('En retard : 12 j / 7 j')).toBeInTheDocument()
  expect(screen.getByText('2 j / 14 j')).toBeInTheDocument()
})
test('a new one posts the exact body; the defect is required', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/qualite/nc': { id: 3 } })
  renderWithProviders(<NonConformitiesPage />)
  await screen.findByText('NC-2026-0001')
  await u.click(screen.getByRole('button', { name: 'Nouvelle non-conformité' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le défaut est requis.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Défaut constaté'), 'Rayure')
  await u.click(dlg().getByLabelText('Gravité'))
  await u.click(await screen.findByRole('option', { name: 'Critique' }))
  await u.click(dlg().getByLabelText('Ordre de fabrication'))
  await u.click(await screen.findByRole('option', { name: /OF-7/ }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ type_defaut: 'Rayure', gravite: 'CRITIQUE', statut: 'OUVERTE', of_id: 7 })
})
test('opened from a check, the form is prefilled with that check', async () => {
  const calls = mockApi({ ...base, 'POST /api/qualite/nc': { id: 3 } })
  renderWithProviders(<NonConformitiesPage />, '/?cq=1&of=7')
  const d = within(await screen.findByRole('dialog'))
  await waitFor(() => expect(d.getByLabelText('Contrôle lié')).toHaveValue('CQ-2026-0001'))
  await waitFor(() => expect(d.getByLabelText('Ordre de fabrication')).toHaveValue('OF-7 · Axe'))
  expect(calls).toBeDefined()
})
test('a duplicate for the same check is explained and can be forced', async () => {
  const u = userEvent.setup()
  let n = 0
  const calls = mockApi({ ...base, 'POST /api/qualite/nc': () => (++n === 1 ? fail(409, 'Une NC est déjà ouverte pour ce CQ (NC-2026-0001).') : { id: 4 }) })
  renderWithProviders(<NonConformitiesPage />, '/?cq=1&of=7')
  const d = within(await screen.findByRole('dialog'))
  await u.type(d.getByLabelText('Défaut constaté'), 'Rayure')
  await u.click(d.getByRole('button', { name: 'Enregistrer' }))
  expect(await d.findByText('Une NC est déjà ouverte pour ce CQ (NC-2026-0001).')).toBeInTheDocument()
  await u.click(d.getByRole('button', { name: 'Créer quand même' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2))
  expect(calls.filter((c) => c.method === 'POST')[1].body.confirm_duplicate).toBe(true)
})
test('an open NC can be taken in charge', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/qualite/nc/1': { message: 'ok' } })
  renderWithProviders(<NonConformitiesPage />)
  await u.click(await screen.findByText('NC-2026-0001'))
  expect(await dlg().findByText('NC NC-2026-0001 créée')).toBeInTheDocument()
  await u.click(dlg().getByRole('button', { name: 'Prendre en charge' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ statut: 'EN_COURS' })
})
test('closing requires the three checks, a corrective action and a reason, then sends them', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/qualite/nc/2': { message: 'ok' } })
  renderWithProviders(<NonConformitiesPage />)
  await u.click(await screen.findByText('NC-2026-0002'))
  await u.click(await dlg().findByRole('button', { name: 'Clôturer' }))
  await u.click(dlg().getByRole('button', { name: 'Confirmer la clôture' }))
  expect(await dlg().findByText('Cochez les trois points de contrôle.')).toBeInTheDocument()
  await u.click(dlg().getByLabelText('Cause racine identifiée'))
  await u.click(dlg().getByLabelText('Action corrective mise en œuvre'))
  await u.click(dlg().getByLabelText('Efficacité vérifiée'))
  await u.type(dlg().getByLabelText('Motif de clôture (5 caractères minimum)'), 'ok')
  await u.click(dlg().getByRole('button', { name: 'Confirmer la clôture' }))
  expect(await dlg().findByText('Le motif doit faire au moins 5 caractères.')).toBeInTheDocument()
  await u.type(dlg().getByLabelText('Motif de clôture (5 caractères minimum)'), ' vérifié sur 3 lots')
  await u.click(dlg().getByRole('button', { name: 'Confirmer la clôture' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  const b = calls.find((c) => c.method === 'PUT')!.body
  expect(b).toMatchObject({ statut: 'CLOTUREE', closure_reason: 'ok vérifié sur 3 lots', action_corrective: 'Reprise', closure_checklist: { root_cause_identified: true, corrective_action_implemented: true, effectiveness_verified: true } })
  expect(b.date_cloture).toMatch(/^\d{4}-\d{2}-\d{2}$/)
})
test('closing without a corrective action is refused locally', async () => {
  const u = userEvent.setup()
  const calls = mockApi(base)
  renderWithProviders(<NonConformitiesPage />)
  await u.click(await screen.findByText('NC-2026-0001'))
  await u.click(await dlg().findByRole('button', { name: 'Clôturer' }))
  await u.click(dlg().getByLabelText('Cause racine identifiée'))
  await u.click(dlg().getByLabelText('Action corrective mise en œuvre'))
  await u.click(dlg().getByLabelText('Efficacité vérifiée'))
  await u.type(dlg().getByLabelText('Motif de clôture (5 caractères minimum)'), 'terminé bien')
  await u.click(dlg().getByRole('button', { name: 'Confirmer la clôture' }))
  expect(await dlg().findByText('L’action corrective est obligatoire.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
})
test('a closed NC offers no transition', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'GET /api/qualite/nc': [{ ...NCS[0], statut: 'CLOTUREE' }] })
  renderWithProviders(<NonConformitiesPage />)
  await u.click(await screen.findByText('NC-2026-0001'))
  await dlg().findByText('Historique')
  expect(dlg().queryByRole('button', { name: 'Clôturer' })).toBeNull()
  expect(dlg().queryByRole('button', { name: 'Prendre en charge' })).toBeNull()
})
test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/qualite/nc': () => fail(403, 'Accès refusé') })
  renderWithProviders(<NonConformitiesPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('opened from a work order (?of=), the form opens with that order selected', async () => {
  mockApi(base)
  renderWithProviders(<NonConformitiesPage />, '/?of=7')
  const d = within(await screen.findByRole('dialog'))
  await waitFor(() => expect(d.getByLabelText('Ordre de fabrication')).toHaveValue('OF-7 · Axe'))
})
