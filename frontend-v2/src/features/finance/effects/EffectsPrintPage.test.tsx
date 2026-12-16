import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../../auth/AuthProvider'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { EffectsPrintPage } from './EffectsPrintPage'

const GAB = { largeur: 175, hauteur: 80, support: 'FORMAT', decalage_x: 0, decalage_y: 0, taille: 10, champs: { montant_chiffres: { x: 132, y: 9, w: 38, visible: true } } }
const base = {
  'GET /api/effets/gabarits': { gabarits: [], champs: { CHEQUE: { montant_chiffres: 'Montant en chiffres' }, TRAITE: { montant_chiffres: 'Montant en chiffres' } }, defauts: { CHEQUE: GAB, TRAITE: { ...GAB, largeur: 210 } } },
  'GET /api/effets/a-imprimer': [{ id: 9, type_effet: 'TRAITE', montant: 1500, numero: 'LC-7', echeance: '2027-01-31', beneficiaire: 'Acier Sfax', paiement_numero: 'PF-2026-004', date_creation: '2026-12-01', source_type: 'PAIEMENT_FOURNISSEUR', source_id: 9, imprime: false, tire_nom: 'SOFEM' }],
  'GET /api/effets/historique': [],
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 't')
  localStorage.setItem('role', 'FINANCE')
  URL.createObjectURL = vi.fn(() => 'blob:x')
})
afterEach(() => vi.unstubAllGlobals())

test('prepares a bill from an issued supplier payment and prints it (recorded)', async () => {
  const calls = mockApi({ ...base, 'POST /api/effets/imprimer': () => new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }) })
  renderWithProviders(<AuthProvider><EffectsPrintPage /></AuthProvider>)
  await userEvent.click(await screen.findByRole('button', { name: /Préparer/ }))
  expect(screen.getByLabelText("À l'ordre de")).toHaveValue('Acier Sfax')
  expect(screen.getByLabelText('Tiré : nom')).toHaveValue('SOFEM')
  await userEvent.click(screen.getByRole('button', { name: /^Imprimer$/ }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/effets/imprimer')).toBe(true))
  expect(calls.find((c) => c.path === '/api/effets/imprimer')!.body).toMatchObject({ type_effet: 'TRAITE', montant: 1500, echeance: '2027-01-31', source_id: 9, apercu: false })
})

test('a bill needs a due date', async () => {
  const calls = mockApi(base)
  renderWithProviders(<AuthProvider><EffectsPrintPage /></AuthProvider>)
  await userEvent.click(await screen.findByRole('radio', { name: 'Lettre de change (traite)' }))
  await userEvent.type(screen.getByLabelText('Montant (TND)'), '100')
  await userEvent.click(screen.getByRole('button', { name: /^Imprimer$/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent("L'échéance est obligatoire")
  expect(calls.some((c) => c.path === '/api/effets/imprimer')).toBe(false)
})

test('layouts are read-only for non-administrators, the calibration sheet stays available', async () => {
  mockApi(base)
  renderWithProviders(<AuthProvider><EffectsPrintPage /></AuthProvider>)
  expect(await screen.findByRole('button', { name: /Feuille de calibrage/ })).toBeEnabled()
  expect(screen.getByLabelText('Montant en chiffres x')).toBeDisabled()
  expect(screen.queryByLabelText('Nom du gabarit')).not.toBeInTheDocument()
})
