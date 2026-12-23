import { render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { createQueryClient } from '../../../lib/queryClient'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { OperationTypesPage } from './OperationTypesPage'


const TYPES = [
  { id: 1, nom: 'Usinage', description: 'Enlèvement de matière', ordre: 1, actif: true, created_at: '2026-01-10T08:00:00', updated_at: '2026-01-10T08:00:00' },
  { id: 2, nom: 'Assemblage', description: null, ordre: 2, actif: true },
  { id: 3, nom: 'Peinture', description: 'Ancienne cabine', ordre: 3, actif: false },
]
const base = { 'GET /api/operation-types/all': TYPES }
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
const dlg = () => within(screen.getByRole('dialog'))

test('lists every operation type with its active or inactive status', async () => {
  mockApi(base)
  renderWithProviders(<OperationTypesPage />)
  expect(await screen.findByText('Usinage')).toBeInTheDocument()
  expect(screen.getByText('Enlèvement de matière')).toBeInTheDocument()
  expect(screen.getByText('Peinture')).toBeInTheDocument()
  expect(screen.getByText('Inactif')).toBeInTheDocument()
  expect(screen.getAllByText('Actif')).toHaveLength(2)
})

test('a new type posts the name, description and suggested order; the name is required', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'POST /api/operation-types': { id: 4, message: 'Opération créée' } })
  renderWithProviders(<OperationTypesPage />)
  await screen.findByText('Usinage')
  await u.click(screen.getByRole('button', { name: 'Nouvelle opération' }))
  expect(dlg().getByLabelText('Ordre')).toHaveValue('4')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByText('Le nom est requis.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(dlg().getByLabelText('Nom'), 'Soudure')
  await u.type(dlg().getByLabelText('Description'), 'MIG/MAG')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ nom: 'Soudure', description: 'MIG/MAG', ordre: 4 })
})

test('a duplicate name shows the server refusal in the drawer', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'POST /api/operation-types': () => fail(400, 'Opération \'Usinage\' existe déjà') })
  renderWithProviders(<OperationTypesPage />)
  await screen.findByText('Usinage')
  await u.click(screen.getByRole('button', { name: 'Nouvelle opération' }))
  await u.type(dlg().getByLabelText('Nom'), 'Usinage')
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('existe déjà')
})

test('editing can deactivate a type and sends the full set of fields', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'PUT /api/operation-types/1': { message: 'Opération mise à jour' } })
  renderWithProviders(<OperationTypesPage />)
  await u.click(await screen.findByText('Usinage'))
  expect(dlg().getByLabelText('Nom')).toHaveValue('Usinage')
  await u.click(dlg().getByLabelText('Statut'))
  await u.click(await screen.findByRole('option', { name: 'Inactif' }))
  await u.click(dlg().getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ nom: 'Usinage', description: 'Enlèvement de matière', ordre: 1, actif: false })
})

test('deleting needs a confirmation and reports what the server did', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ ...base, 'DELETE /api/operation-types/1': { message: 'Opération désactivée (2 OFs liés)' } })
  renderWithProviders(<OperationTypesPage />)
  await u.click(await screen.findByText('Usinage'))
  await u.click(dlg().getByRole('button', { name: 'Supprimer' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  expect(dlg().getByText(/désactivée au lieu d’être supprimée/)).toBeInTheDocument()
  await u.click(dlg().getByRole('button', { name: 'Confirmer la suppression' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
  expect(await screen.findByRole('status')).toHaveTextContent('Opération désactivée (2 OFs liés)')
})

test('a refused deletion keeps the drawer open and shows the error', async () => {
  const u = userEvent.setup()
  mockApi({ ...base, 'DELETE /api/operation-types/1': () => fail(403, 'Accès réservé aux managers et administrateurs') })
  renderWithProviders(<OperationTypesPage />)
  await u.click(await screen.findByText('Usinage'))
  await u.click(dlg().getByRole('button', { name: 'Supprimer' }))
  await u.click(dlg().getByRole('button', { name: 'Confirmer la suppression' }))
  expect(await dlg().findByRole('alert')).toHaveTextContent('Accès réservé aux managers et administrateurs')
})

test('403 explains the missing access', async () => {
  mockApi({ ...base, 'GET /api/operation-types/all': () => fail(403, 'Accès refusé') })
  renderWithProviders(<OperationTypesPage />)
  expect(await screen.findByText('Vous n’avez pas accès à cette page.')).toBeInTheDocument()
})

test('the catalogue does not reuse the short list the work order form loaded', async () => {
  mockApi(base)
  const qc = createQueryClient({ retry: false })
  qc.setQueryData(['operation-types'], TYPES.filter((x) => x.actif).map(({ id, nom }) => ({ id, nom })))
  render(<QueryClientProvider client={qc}><MemoryRouter><OperationTypesPage /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText('Peinture')).toBeInTheDocument()
  expect(qc.getQueryData<unknown[]>(['operation-types'])).toHaveLength(2)      // the pickers keep the active ones only
})
