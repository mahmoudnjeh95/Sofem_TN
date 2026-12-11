import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { EInvoicePage, type EInvoice } from './EInvoicePage'

const inv = (id: number, extra: Partial<EInvoice> = {}): EInvoice => ({
  id, numero: `FAC-2026-00${id}`, date_facture: '2026-12-0' + id, client_nom: `Client ${id}`, client_mf: '1234567AAM000',
  montant_ttc: 100 * id, statut: 'ENVOYEE', efacture_soumise: false, problemes: [], ...extra,
})
const list = (factures: EInvoice[], extra = {}) => ({ factures, counts: { a_soumettre: 2, soumises: 1, bloquees: 1, toutes: 3 }, societe_probleme: null, ...extra })
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

test('lists the invoices to submit with counters, and a blocked one with its reason', async () => {
  const calls = mockApi({ 'GET /api/efacture': list([inv(1), inv(2, { problemes: ['Matricule fiscal du client manquant'] })]) })
  renderWithProviders(<EInvoicePage />)
  expect(await screen.findByText('FAC-2026-001')).toBeInTheDocument()
  expect(calls[0].url).toContain('statut=a_soumettre')
  expect(screen.getByTestId('einv-pending')).toHaveTextContent('2')
  expect(screen.getByTestId('einv-blocked')).toHaveTextContent('1')
  expect(screen.getByTestId('einv-submitted')).toHaveTextContent('1')
  const blocked = screen.getByTestId('einv-row-2')
  expect(blocked).toHaveTextContent('Matricule fiscal du client manquant')
  expect(within(blocked).getByRole('link', { name: 'Corriger dans Clients' })).toHaveAttribute('href', '/sales/customers')
  expect(within(blocked).getByRole('button', { name: 'Télécharger le XML de FAC-2026-002' })).toBeDisabled()
  expect(within(screen.getByTestId('einv-row-1')).getByRole('button', { name: 'Télécharger le XML de FAC-2026-001' })).toBeEnabled()
})

test('bulk: select all, download the ZIP, then mark the selection submitted with a TTN reference', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    'GET /api/efacture': list([inv(1), inv(2)]),
    'POST /api/efacture/export': () => new Response('zip', { status: 200, headers: { 'content-disposition': 'attachment; filename="TEIF.zip"' } }),
    'PUT /api/efacture/statut': { ok: true },
  })
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  renderWithProviders(<EInvoicePage />)
  await screen.findByText('FAC-2026-001')
  const bulk = screen.getByTestId('einv-bulk')
  expect(within(bulk).getByRole('button', { name: 'Télécharger les XML (ZIP)' })).toBeDisabled()
  await u.click(within(bulk).getByRole('checkbox'))
  expect(bulk).toHaveTextContent('2 factures sélectionnées')
  await u.click(within(bulk).getByRole('button', { name: 'Télécharger les XML (ZIP)' }))
  await waitFor(() => expect(calls.find((c) => c.path === '/api/efacture/export')?.body).toEqual({ ids: [1, 2] }))
  expect(await screen.findByRole('status')).toHaveTextContent('2 fichiers XML téléchargés (ZIP).')
  await u.type(within(bulk).getByLabelText('Référence TTN (facultatif)'), 'TTN-77')
  await u.click(within(bulk).getByRole('button', { name: 'Marquer soumises' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ ids: [1, 2], soumise: true, reference: 'TTN-77' }))
  expect(await screen.findByRole('status')).toHaveTextContent('2 factures marquées soumises.')
})

test('one invoice can be marked submitted, and a submitted one back to not submitted', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    'GET /api/efacture': (c: { url: string }) => (c.url.includes('statut=soumises')
      ? list([inv(3, { efacture_soumise: true, efacture_soumise_at: '2026-12-10T09:00:00', efacture_soumise_par_nom: 'Amine B', efacture_reference: 'R-9' })])
      : list([inv(1)])),
    'PUT /api/efacture/statut': { ok: true },
  })
  renderWithProviders(<EInvoicePage />)
  await u.click(within(await screen.findByTestId('einv-row-1')).getByRole('button', { name: 'Marquer soumise' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')[0]?.body).toEqual({ ids: [1], soumise: true }))
  await u.click(screen.getByRole('button', { name: /^Soumises/ }))
  const row = await screen.findByTestId('einv-row-3')
  expect(row).toHaveTextContent('Soumise le 10/12/2026 par Amine B')
  expect(row).toHaveTextContent('R-9')
  await u.click(within(row).getByRole('button', { name: 'Marquer non soumise' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')[1]?.body).toEqual({ ids: [3], soumise: false }))
})

test('a missing company tax number is shown with a link to the settings (admin); server errors are shown', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'ADMIN')
  mockApi({
    'GET /api/efacture': list([inv(1)], { societe_probleme: 'Matricule fiscal de la société invalide' }),
    'POST /api/efacture/export': fail(400, 'Factures à corriger avant export — FAC-2026-001 : Matricule fiscal de la société invalide'),
  })
  renderWithProviders(<EInvoicePage />)
  const warn = await screen.findByText('Matricule fiscal de la société invalide')
  expect(within(warn.closest('[role="alert"]') as HTMLElement).getByRole('link', { name: 'Ouvrir les paramètres' })).toHaveAttribute('href', '/admin/settings')
  await u.click(within(screen.getByTestId('einv-row-1')).getByRole('checkbox'))
  await u.click(screen.getByRole('button', { name: 'Télécharger les XML (ZIP)' }))
  expect(await screen.findByText(/Factures à corriger avant export/)).toBeInTheDocument()
})

test('finance (not admin) is told to ask an administrator instead of a settings link it cannot open', async () => {
  localStorage.setItem('token', 't'); localStorage.setItem('role', 'FINANCE')
  mockApi({ 'GET /api/efacture': list([inv(1)], { societe_probleme: 'Matricule fiscal de la société invalide' }) })
  renderWithProviders(<EInvoicePage />)
  const warn = (await screen.findByText('Matricule fiscal de la société invalide')).closest('[role="alert"]') as HTMLElement
  expect(warn).toHaveTextContent('Demandez à un administrateur')
  expect(within(warn).queryByRole('link')).toBeNull()
})
