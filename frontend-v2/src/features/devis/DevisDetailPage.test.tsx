import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { DevisDetailPage } from './DevisDetailPage'

const mk = (statut: string, extra = {}) => ({
  id: 3, numero: 'DEV-0003', client_id: 5, client_name: 'Delta Mécanique', date_devis: '2026-11-01', date_validite: '2026-12-01',
  montant_ht: 250, montant_fodec: 2.5, taux_tva: 19, montant_tva: 47.975, timbre: 1, montant_ttc: 301.475, statut, notes: 'Livraison sous 15 j',
  lignes: [{ id: 1, produit_id: 1, designation: 'Axe transmission Ø120', quantite: 2, prix_unitaire_ht: 125, montant_ht: 250 }], ...extra,
})
const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/quotes/:id" element={<DevisDetailPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/quotes/3')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows the quote with its lines and server-computed totals', async () => {
  mockApi({ 'GET /api/devis/3': mk('ENVOYE') })
  mount()
  expect(await screen.findByRole('heading', { name: /DEV-0003/ })).toBeInTheDocument()
  expect(screen.getByText('Axe transmission Ø120')).toBeInTheDocument()
  expect(screen.getByText('Delta Mécanique')).toBeInTheDocument()
  expect(screen.getByText('Livraison sous 15 j')).toBeInTheDocument()
  expect(screen.getByTestId('total-ttc').textContent).toMatch(/301[,.]475/)
  expect(screen.getByText('Envoyé')).toBeInTheDocument()
})
test('a draft can be marked as sent', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('BROUILLON'), 'PUT /api/devis/3/statut': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Marquer comme envoyé' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ statut: 'ENVOYE' })
})
test('a sent quote can be accepted or refused', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('ENVOYE'), 'PUT /api/devis/3/statut': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Client a refusé' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ statut: 'REFUSE' }))
})
test('an accepted quote converts to an order and tells the user which one', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('ACCEPTE'), 'POST /api/devis/3/convert': { id: 40, numero: 'CMD-0040' } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Convertir en commande' }))
  expect(calls.filter((c) => c.method === 'POST').length).toBe(0) // asks first
  await u.click(screen.getByRole('button', { name: 'Oui, créer la commande' }))
  expect(await screen.findByText('Commande CMD-0040 créée')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Voir la commande' })).toHaveAttribute('href', '/sales/orders/40')
  expect(calls.filter((c) => c.method === 'POST').length).toBe(1)
})
test('an already converted quote links to its order without calling the server', async () => {
  const calls = mockApi({ 'GET /api/devis/3': mk('CONVERTI', { commande_id: 40, commande_numero: 'CMD-0040' }), 'POST /api/devis/3/convert': { id: 41, numero: 'CMD-0041' } })
  mount()
  expect(await screen.findByRole('link', { name: 'Ouvrir la commande CMD-0040' })).toHaveAttribute('href', '/sales/orders/40')
  expect(screen.queryByRole('button', { name: 'Convertir en commande' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Supprimer le devis' })).toBeNull()
  expect(calls.filter((c) => c.method === 'POST').length).toBe(0)
})
test('a draft can be edited; an accepted quote cannot be deleted', async () => {
  mockApi({ 'GET /api/devis/3': mk('BROUILLON') })
  const v = mount()
  expect(await screen.findByRole('link', { name: 'Modifier' })).toHaveAttribute('href', '/sales/quotes/3/edit')
  v.unmount()
  mockApi({ 'GET /api/devis/3': mk('ACCEPTE') })
  mount()
  await screen.findByRole('button', { name: 'Convertir en commande' })
  expect(screen.queryByRole('button', { name: 'Supprimer le devis' })).toBeNull()
})
test('lines without a catalogue item are flagged before conversion', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/devis/3': mk('ACCEPTE', { client_id: null, client_nom: 'Prospect X', lignes: [{ id: 1, produit_id: null, designation: 'Montage sur site', quantite: 1, prix_unitaire_ht: 250, montant_ht: 250 }] }) })
  mount()
  expect(await screen.findByText('hors catalogue')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Convertir en commande' }))
  expect(screen.getByText(/« Prospect X » n'est pas encore un client enregistré/)).toBeInTheDocument()
})
test('on conversion, a product typed as new is ticked with unit pcs and created; the sheet to complete is linked', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T'); localStorage.setItem('role', 'MANAGER')
  const calls = mockApi({
    'GET /api/devis/3': mk('ACCEPTE', { lignes: [{ id: 7, produit_id: null, designation: 'Rouleau spécial Ø300', quantite: 4, prix_unitaire_ht: 480, montant_ht: 1920, nouveau_produit: true }] }),
    'GET /api/materiaux': [],
    'POST /api/devis/3/convert': { id: 40, numero: 'CMD-0040', produits_crees: [{ id: 90, code: 'SOFEM-090', nom: 'Rouleau spécial Ø300', ligne_id: 7, a_completer: false }], produits_en_attente: 0 },
  })
  mount()
  expect(await screen.findByText(/Ils seront ajoutés automatiquement au catalogue/)).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Convertir en commande' }))
  expect(screen.getByRole('checkbox', { name: /Ajouter « Rouleau spécial Ø300 »/ })).toBeChecked()
  expect(screen.getByLabelText('Nom du produit')).toHaveValue('Rouleau spécial Ø300')
  expect(screen.getByLabelText('Prix de vente HT *')).toHaveValue('480')
  expect(screen.getByLabelText('Unité *')).toHaveValue('pcs')
  await u.clear(screen.getByLabelText('Unité *'))
  await u.click(screen.getByRole('button', { name: 'Oui, créer la commande' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("indiquez l'unité")
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
  await u.type(screen.getByLabelText('Unité *'), 'kg')
  await u.click(screen.getByRole('button', { name: 'Oui, créer la commande' }))
  expect(await screen.findByText('Commande CMD-0040 créée')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ nouveaux_produits: [{ ligne_id: 7, nom: 'Rouleau spécial Ø300', unite: 'kg', prix_vente_ht: 480, famille: null, materiau_id: null }] })
})
test('a product created automatically is pinned with a link to complete its sheet', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T'); localStorage.setItem('role', 'MANAGER')
  mockApi({
    'GET /api/devis/3': mk('ACCEPTE', { lignes: [{ id: 7, produit_id: null, designation: 'Carter CX-9', quantite: 1, prix_unitaire_ht: 350, montant_ht: 350, nouveau_produit: true }] }),
    'GET /api/materiaux': [],
    'POST /api/devis/3/convert': { id: 40, numero: 'CMD-0040', produits_crees: [{ id: 91, code: 'SOFEM-091', nom: 'Carter CX-9', ligne_id: 7, a_completer: true }], produits_en_attente: 0 },
  })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Convertir en commande' }))
  await u.click(screen.getByRole('button', { name: 'Oui, créer la commande' }))
  expect(await screen.findByText(/1 produit ajouté au catalogue : complétez sa fiche/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Compléter la fiche' })).toHaveAttribute('href', '/stock/products?edit=91')
})
test('unticking a product typed as new sends "do not create"; a service line stays plain text', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T'); localStorage.setItem('role', 'MANAGER')
  const calls = mockApi({
    'GET /api/devis/3': mk('ACCEPTE', { lignes: [
      { id: 7, produit_id: null, designation: 'Rouleau spécial Ø300', quantite: 4, prix_unitaire_ht: 480, montant_ht: 1920, nouveau_produit: true },
      { id: 8, produit_id: null, designation: 'Transport', quantite: 1, prix_unitaire_ht: 60, montant_ht: 60 },
    ] }),
    'GET /api/materiaux': [], 'POST /api/devis/3/convert': { id: 41, numero: 'CMD-0041' },
  })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Convertir en commande' }))
  expect(screen.getByRole('checkbox', { name: /Ajouter « Transport »/ })).not.toBeChecked()
  await u.click(screen.getByRole('checkbox', { name: /Ajouter « Rouleau spécial Ø300 »/ }))
  await u.click(screen.getByRole('button', { name: 'Oui, créer la commande' }))
  expect(await screen.findByText('Commande CMD-0041 créée')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ nouveaux_produits: [{ ligne_id: 7, create: false }] })
})
test('Finance converts without product sheets: the typed new products wait for a manager', async () => {
  const u = userEvent.setup()
  localStorage.setItem('role', 'FINANCE')
  const calls = mockApi({
    'GET /api/devis/3': mk('ACCEPTE', { lignes: [{ id: 7, produit_id: null, designation: 'Rouleau spécial Ø300', quantite: 4, prix_unitaire_ht: 480, montant_ht: 1920, nouveau_produit: true }] }),
    'GET /api/materiaux': [], 'POST /api/devis/3/convert': { id: 41, numero: 'CMD-0041', produits_crees: [], produits_en_attente: 1 },
  })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Convertir en commande' }))
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(screen.getByText(/Seul un responsable \(Manager \/ Admin\) peut les ajouter au catalogue/)).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Oui, créer la commande' }))
  expect(await screen.findByText('Commande CMD-0041 créée')).toBeInTheDocument()
  expect(calls.find((c) => c.method === 'POST')!.body).toEqual({})
  expect(screen.getByText(/1 nouveau produit attend qu'un responsable le crée/)).toBeInTheDocument()
})
test('refused quotes offer no workflow button', async () => {
  mockApi({ 'GET /api/devis/3': mk('REFUSE') })
  mount()
  await screen.findByRole('heading', { name: /DEV-0003/ })
  for (const n of ['Marquer comme envoyé', 'Client a accepté', 'Convertir en commande']) expect(screen.queryByRole('button', { name: n })).toBeNull()
})
test('PDF is fetched with the Authorization header and opened as a blob', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'T0K')
  const calls = mockApi({ 'GET /api/devis/3': mk('ENVOYE'), 'GET /api/devis/3/pdf': new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }) })
  const win = { location: { href: '' }, close: vi.fn(), document: { write: vi.fn() } }
  const open = vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window)
  URL.createObjectURL = vi.fn(() => 'blob:pdf')
  mount()
  await u.click(await screen.findByRole('button', { name: 'Télécharger le PDF' }))
  await waitFor(() => expect(open).toHaveBeenCalledWith('blob:pdf', '_blank', 'noopener'))
  expect(calls.find((c) => c.path === '/api/devis/3/pdf')!.url).not.toMatch(/token=/)
  open.mockRestore()
})
test('deleting needs confirmation and returns to the list', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('BROUILLON'), 'DELETE /api/devis/3': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Supprimer le devis' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  expect(screen.getByText('Supprimer ce devis définitivement ?')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Confirmer la suppression' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/quotes'))
})
test('a missing quote says so, with a way back', async () => {
  mockApi({ 'GET /api/devis/3': () => fail(404, 'Devis introuvable') })
  mount()
  expect(await screen.findByText('Devis introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retour aux devis' })).toHaveAttribute('href', '/sales/quotes')
})
test('a failed status change shows the server message', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/devis/3': mk('BROUILLON'), 'PUT /api/devis/3/statut': () => fail(400, 'Statut invalide') })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Marquer comme envoyé' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Statut invalide')
})

test('a status change sends the version on screen; if someone else saved first the page reloads and says so', async () => {
  const u = userEvent.setup()
  let doc = mk('BROUILLON', { version: 3 })
  const calls = mockApi({
    'GET /api/devis/3': () => doc,
    'PUT /api/devis/3/statut': () => new Response(JSON.stringify({ ok: false, code: 'HTTP_409', error: { code: 'VERSION_CONFLICT', error: 'Ce document a été modifié par quelqu\u2019un d\u2019autre depuis que vous l\u2019avez ouvert' } }),
      { status: 409, headers: { 'content-type': 'application/json' } }),
  })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Marquer comme envoyé' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  expect(calls.find((c) => c.method === 'PUT')!.headers['If-Match']).toBe('"3"')
  expect(await screen.findByRole('alert')).toHaveTextContent('modifié par quelqu\u2019un d\u2019autre')
  doc = mk('ENVOYE', { version: 4 })                                               // what the other person saved
  await waitFor(() => expect(calls.filter((c) => c.method === 'GET' && c.path === '/api/devis/3').length).toBeGreaterThan(1))
})

test('deleting cannot be confirmed twice', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('BROUILLON'), 'DELETE /api/devis/3': () => new Promise(() => {}) })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Supprimer le devis' }))
  const ok = screen.getByRole('button', { name: 'Confirmer la suppression' })
  await u.click(ok)
  await waitFor(() => expect(ok).toBeDisabled())
  expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1)
})

test('an accepted quote without a customer asks for one instead of failing to convert', async () => {
  const u = userEvent.setup()
  let quote = mk('ACCEPTE', { client_id: null, client_nom: null, client_name: 'Inconnu' })
  const calls = mockApi({
    'GET /api/devis/3': () => new Response(JSON.stringify(quote)), 'GET /api/clients': [{ id: 5, nom: 'Delta Mécanique' }],
    'PUT /api/devis/3/client': () => { quote = mk('ACCEPTE'); return new Response('{}') },
  })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Convertir en commande' }))
  expect(screen.queryByRole('button', { name: 'Oui, créer la commande' })).toBeNull()
  await u.click(await screen.findByRole('option', { name: /Delta Mécanique/ }))
  await u.click(screen.getByRole('button', { name: 'Enregistrer le client' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Enregistrer le client' })).toBeNull())
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ client_id: 5 })
  await u.click(screen.getByRole('button', { name: 'Convertir en commande' }))
  expect(screen.getByRole('button', { name: 'Oui, créer la commande' })).toBeInTheDocument()
})
test('a prospect typed by name can be saved on a quote without a customer', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/devis/3': mk('ENVOYE', { client_id: null, client_nom: null }), 'GET /api/clients': [], 'PUT /api/devis/3/client': {} })
  mount()
  await u.type(await screen.findByLabelText('Client'), 'Prospect Zed{Enter}')
  await u.click(screen.getByRole('button', { name: 'Enregistrer le client' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ client_nom: 'Prospect Zed' }))
})
