import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { EInvoicePage, type EInvoice } from './EInvoicePage'

const inv = (id: number, extra: Partial<EInvoice> = {}): EInvoice => ({
  type: 'FACTURE', id, numero: `FAC-2026-00${id}`, date_doc: '2026-12-0' + id, client_nom: `Client ${id}`, client_mf: '1234567AAM000',
  montant_ttc: 100 * id, statut: 'ENVOYEE', efacture_soumise: false, problemes: [], ...extra,
})
const list = (documents: EInvoice[], extra = {}) => ({ documents, counts: { a_soumettre: 2, soumises: 1, bloquees: 1, toutes: 3 }, societe_probleme: null, ...extra })
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

test('lists the invoices to submit with counters, and a blocked one with its reason', async () => {
  const calls = mockApi({ 'GET /api/efacture': list([inv(1), inv(2, { problemes: ['Matricule fiscal du client manquant'] })]) })
  renderWithProviders(<EInvoicePage />)
  expect(await screen.findByText('FAC-2026-001')).toBeInTheDocument()
  expect(calls[0].url).toContain('statut=a_soumettre')
  expect(screen.getByTestId('einv-pending')).toHaveTextContent('2')
  expect(screen.getByTestId('einv-blocked')).toHaveTextContent('1')
  expect(screen.getByTestId('einv-submitted')).toHaveTextContent('1')
  const blocked = screen.getByTestId('einv-row-FACTURE-2')
  expect(blocked).toHaveTextContent('Matricule fiscal du client manquant')
  expect(within(blocked).getByRole('link', { name: 'Corriger dans Clients' })).toHaveAttribute('href', '/sales/customers')
  expect(within(blocked).getByRole('button', { name: 'Télécharger le XML de FAC-2026-002' })).toBeDisabled()
  expect(within(screen.getByTestId('einv-row-FACTURE-1')).getByRole('button', { name: 'Télécharger le XML de FAC-2026-001' })).toBeEnabled()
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
  expect(bulk).toHaveTextContent('2 documents sélectionnés')
  await u.click(within(bulk).getByRole('button', { name: 'Télécharger les XML (ZIP)' }))
  await waitFor(() => expect(calls.find((c) => c.path === '/api/efacture/export')?.body).toEqual({ ids: [1, 2], avoir_ids: [] }))
  expect(await screen.findByRole('status')).toHaveTextContent('2 fichiers XML téléchargés (ZIP).')
  await u.type(within(bulk).getByLabelText('Référence TTN (facultatif)'), 'TTN-77')
  await u.click(within(bulk).getByRole('button', { name: 'Marquer soumises' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ ids: [1, 2], avoir_ids: [], soumise: true, reference: 'TTN-77' }))
  expect(await screen.findByRole('status')).toHaveTextContent('2 documents marqués soumis.')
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
  await u.click(within(await screen.findByTestId('einv-row-FACTURE-1')).getByRole('button', { name: 'Marquer soumise' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')[0]?.body).toEqual({ ids: [1], avoir_ids: [], soumise: true }))
  await u.click(screen.getByRole('button', { name: /^Soumises/ }))
  const row = await screen.findByTestId('einv-row-FACTURE-3')
  expect(row).toHaveTextContent('Soumise le 10/12/2026 par Amine B')
  expect(row).toHaveTextContent('R-9')
  await u.click(within(row).getByRole('button', { name: 'Marquer non soumise' }))
  await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')[1]?.body).toEqual({ ids: [3], avoir_ids: [], soumise: false }))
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
  await u.click(within(screen.getByTestId('einv-row-FACTURE-1')).getByRole('checkbox'))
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

const avoir = (id: number, extra: Partial<EInvoice> = {}): EInvoice => inv(id, {
  type: 'AVOIR', numero: `AV-2026-00${id}`, facture_id: 1, facture_numero: 'FAC-2026-001', montant_ttc: 59.5, ...extra,
})

test('credit notes are listed with their invoice, a warning until the invoice is submitted, and their own XML endpoint', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    'GET /api/efacture': list([inv(1), avoir(1, { avertissements: ["La facture d'origine FAC-2026-001 n'est pas encore marquée soumise"] })]),
    'GET /api/efacture/avoirs/1/xml': () => new Response('<TEIF/>', { status: 200, headers: { 'content-disposition': 'attachment; filename="TEIF_AV.xml"' } }),
    'POST /api/efacture/export': () => new Response('zip', { status: 200 }),
    'PUT /api/efacture/statut': { ok: true },
  })
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  renderWithProviders(<EInvoicePage />)
  const row = await screen.findByTestId('einv-row-AVOIR-1')   // same id as invoice 1: both rows exist
  expect(screen.getByTestId('einv-row-FACTURE-1')).toBeInTheDocument()
  expect(row).toHaveTextContent('AV-2026-001')
  expect(row).toHaveTextContent('Avoir')
  expect(within(row).getByRole('link', { name: 'FAC-2026-001' })).toHaveAttribute('href', '/sales/invoices/1')
  expect(row).toHaveTextContent("La facture d'origine FAC-2026-001 n'est pas encore marquée soumise")
  await u.click(within(row).getByRole('button', { name: 'Télécharger le XML de AV-2026-001' }))
  await waitFor(() => expect(calls.some((c) => c.path === '/api/efacture/avoirs/1/xml')).toBe(true))
  await u.click(within(screen.getByTestId('einv-bulk')).getByRole('checkbox'))
  await u.click(screen.getByRole('button', { name: 'Télécharger les XML (ZIP)' }))
  await waitFor(() => expect(calls.find((c) => c.path === '/api/efacture/export')?.body).toEqual({ ids: [1], avoir_ids: [1] }))
  await u.click(within(row).getByRole('button', { name: 'Marquer soumise' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ ids: [], avoir_ids: [1], soumise: true }))
})

test('the document type filter asks the server for credit notes only', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/efacture': list([inv(1)]) })
  renderWithProviders(<EInvoicePage />)
  await screen.findByText('FAC-2026-001')
  expect(calls[0].url).toContain('type=toutes')
  await u.click(screen.getByRole('button', { name: 'Avoirs' }))
  await waitFor(() => expect(calls.some((c) => c.url.includes('type=AVOIR'))).toBe(true))
})

test('tells whether files are signed, and with whose certificate', async () => {
  mockApi({ 'GET /api/efacture': list([inv(1)], { signature: { configure: true, titulaire: 'Mahmoud Test', valide_au: '2027-06-30T00:00:00+00:00', probleme: null } }) })
  renderWithProviders(<EInvoicePage />)
  expect(await screen.findByTestId('einv-sign')).toHaveTextContent('signés automatiquement avec le certificat de Mahmoud Test (valide jusqu\'au 30/06/2027)')
})

test('unsigned files: says so; a certificate that cannot sign is an alert', async () => {
  localStorage.setItem('token', 't')
  localStorage.setItem('role', 'ADMIN')
  mockApi({ 'GET /api/efacture': list([inv(1)], { signature: { configure: false } }) })
  const { unmount } = renderWithProviders(<EInvoicePage />)
  expect(await screen.findByTestId('einv-sign')).toHaveTextContent('Fichiers non signés')
  expect(screen.getByRole('link', { name: 'Importer le certificat' })).toHaveAttribute('href', '/admin/settings')
  unmount()
  mockApi({ 'GET /api/efacture': list([inv(1)], { signature: { configure: true, titulaire: 'X', probleme: 'Le certificat a expiré le 01/12/2026' } }) })
  renderWithProviders(<EInvoicePage />)
  expect(await screen.findByTestId('einv-sign')).toHaveAttribute('role', 'alert')
  expect(screen.getByTestId('einv-sign')).toHaveTextContent('a expiré')
})

const TTN_ON = { ttn: { configure: true, environnement: 'TEST' } }

test('TTN not set up: no send button, a hint instead', async () => {
  mockApi({ 'GET /api/efacture': list([inv(1)], { ttn: { configure: false } }) })
  renderWithProviders(<EInvoicePage />)
  expect(await screen.findByTestId('einv-ttn-off')).toHaveTextContent('Envoi direct à TTN non configuré')
  expect(screen.queryByRole('button', { name: 'Envoyer à TTN' })).not.toBeInTheDocument()
})

test('send the selection to TTN after confirmation; the outcome is summed up', async () => {
  const u = userEvent.setup()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const calls = mockApi({
    'GET /api/efacture': list([inv(1), inv(2), inv(3, { problemes: ['Matricule fiscal du client manquant'] })], TTN_ON),
    'POST /api/efacture/ttn/envoyer': { resultats: [{ type: 'FACTURE', id: 1, numero: 'FAC-2026-001', statut: 'ACCEPTEE', reference: 'TTN1' }, { type: 'FACTURE', id: 2, numero: 'FAC-2026-002', statut: 'DEPOSEE' }] },
  })
  renderWithProviders(<EInvoicePage />)
  expect(await screen.findByTestId('einv-ttn-test')).toHaveTextContent('mode TEST')
  const bulk = screen.getByTestId('einv-bulk')
  await u.click(within(bulk).getByRole('checkbox'))
  await u.click(within(bulk).getByRole('button', { name: 'Envoyer à TTN' }))
  expect(window.confirm).toHaveBeenCalledWith('Signer et envoyer 2 documents à TTN (TEST) ?')
  await waitFor(() => expect(calls.find((c) => c.path === '/api/efacture/ttn/envoyer')?.body).toEqual({ ids: [1, 2], avoir_ids: [] }))
  expect(await screen.findByRole('status')).toHaveTextContent('TTN : 1 validé, 1 en cours de traitement.')
})

test('a rejection is listed with TTN reason; rows show TTN status and offer refresh', async () => {
  const u = userEvent.setup()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const calls = mockApi({
    'GET /api/efacture': list([
      inv(1, { efacture_ttn_statut: 'REJETEE', efacture_ttn_message: 'E-12 : Matricule client inconnu' }),
      inv(2, { efacture_ttn_statut: 'DEPOSEE', efacture_ttn_envoye_at: '2026-12-12T09:00:00' }),
    ], TTN_ON),
    'POST /api/efacture/ttn/envoyer': { resultats: [{ type: 'FACTURE', id: 1, numero: 'FAC-2026-001', statut: 'REJETEE', message: 'E-12 : Matricule client inconnu' }] },
    'POST /api/efacture/ttn/actualiser': { resultats: [{ type: 'FACTURE', id: 2, numero: 'FAC-2026-002', statut: 'ACCEPTEE', reference: 'TTN9' }] },
  })
  renderWithProviders(<EInvoicePage />)
  expect(await screen.findByTestId('einv-ttn-FACTURE-1')).toHaveTextContent('Rejeté par TTN : E-12 : Matricule client inconnu')
  expect(screen.getByTestId('einv-ttn-FACTURE-2')).toHaveTextContent('Envoyé à TTN le 12/12/2026 : en cours de traitement')
  expect(within(screen.getByTestId('einv-row-FACTURE-2')).queryByRole('button', { name: 'Envoyer FAC-2026-002 à TTN' })).not.toBeInTheDocument()
  await u.click(within(screen.getByTestId('einv-row-FACTURE-1')).getByRole('button', { name: 'Envoyer FAC-2026-001 à TTN' }))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('TTN : 1 rejeté.')
  expect(alert).toHaveTextContent('FAC-2026-001 : E-12 : Matricule client inconnu')
  await u.click(screen.getByRole('button', { name: 'Actualiser le statut TTN de FAC-2026-002' }))
  await waitFor(() => expect(calls.find((c) => c.path === '/api/efacture/ttn/actualiser')?.body).toEqual({ ids: [2], avoir_ids: [] }))
  expect(await screen.findByRole('status')).toHaveTextContent('TTN : 1 validé.')
})

test('a large sending that fails part-way keeps what was already sent and names what was not', async () => {
  const u = userEvent.setup()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const docs = Array.from({ length: 25 }, (_, i) => inv(i + 1, { numero: `FAC-2026-${String(i + 1).padStart(3, '0')}` }))
  let n = 0
  const calls = mockApi({
    'GET /api/efacture': list(docs, TTN_ON),
    'POST /api/efacture/ttn/envoyer': (c: { body?: unknown }) => {
      n += 1
      if (n === 2) return fail(502, 'TTN injoignable')
      return { resultats: (c.body as { ids: number[] }).ids.map((id) => ({ type: 'FACTURE', id, numero: `FAC-2026-${String(id).padStart(3, '0')}`, statut: 'ACCEPTEE' })) }
    },
  })
  renderWithProviders(<EInvoicePage />)
  await screen.findByText('FAC-2026-001')
  const bulk = screen.getByTestId('einv-bulk')
  await u.click(within(bulk).getByRole('checkbox'))
  await u.click(within(bulk).getByRole('button', { name: 'Envoyer à TTN' }))
  const alert = await screen.findByRole('alert')
  expect(calls.filter((c) => c.path === '/api/efacture/ttn/envoyer')).toHaveLength(2)
  expect(alert).toHaveTextContent('TTN : 20 validés, 5 non envoyés.')
  expect(alert).toHaveTextContent('Envoi arrêté : TTN injoignable')
  expect(alert).toHaveTextContent('FAC-2026-025 : non envoyé')
})

test('a document being sent offers refresh, not a second sending; an interrupted one can be sent again', async () => {
  mockApi({
    'GET /api/efacture': list([
      inv(1, { efacture_ttn_statut: 'ENVOI' }),
      inv(2, { efacture_ttn_statut: 'ENVOI', efacture_ttn_interrompu: true }),
    ], TTN_ON),
  })
  renderWithProviders(<EInvoicePage />)
  expect(await screen.findByTestId('einv-ttn-FACTURE-1')).toHaveTextContent('Envoi à TTN en cours')
  const r1 = screen.getByTestId('einv-row-FACTURE-1')
  expect(within(r1).queryByRole('button', { name: 'Envoyer FAC-2026-001 à TTN' })).not.toBeInTheDocument()
  expect(within(r1).getByRole('button', { name: 'Actualiser le statut TTN de FAC-2026-001' })).toBeInTheDocument()
  expect(screen.getByTestId('einv-ttn-FACTURE-2')).toHaveTextContent('Envoi à TTN interrompu')
  expect(within(screen.getByTestId('einv-row-FACTURE-2')).getByRole('button', { name: 'Envoyer FAC-2026-002 à TTN' })).toBeInTheDocument()
})
