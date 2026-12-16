import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../../auth/AuthProvider'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { InvoiceTemplatesPage } from './InvoiceTemplatesPage'

const STANDARD = {
  version: 1, suite_y: 18,
  blocks: [
    { id: 'titre', type: 'titre', x: 120, y: 7, w: 75, h: 28, page: 'first' },
    { id: 'lignes', type: 'lignes', x: 15, y: 81, w: 180, h: 120, page: 'first' },
  ],
}
const LIST = [{ id: 1, nom: 'Export', par_defaut: true, parametres: { facture_titre: 'INVOICE' }, mise_en_page: null, nb_clients: 2 }]

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 't')
  localStorage.setItem('role', 'ADMIN')
})
afterEach(() => vi.unstubAllGlobals())

const renderPage = () => renderWithProviders(<AuthProvider><InvoiceTemplatesPage /></AuthProvider>)

test('lists the templates and edits one: look override, then a designed layout, saved together', async () => {
  const calls = mockApi({
    'GET /api/modeles-document': LIST,
    'GET /api/modeles-document/disposition-standard': STANDARD,
    'PUT /api/modeles-document/1': { ...LIST[0], parametres: { facture_titre: 'FACTURE EXPORT' }, mise_en_page: STANDARD },
  })
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: /Export/ }))
  const title = screen.getByLabelText('Titre de la facture')
  expect(title).toHaveValue('INVOICE')
  await userEvent.clear(title)
  await userEvent.type(title, 'FACTURE EXPORT')
  await userEvent.click(screen.getByRole('button', { name: 'Dessiner la mise en page' }))
  expect(await screen.findByTestId('block-lignes')).toBeInTheDocument()
  // Select a block, then move it with the keyboard (1 mm per arrow press)
  await userEvent.pointer({ keys: '[MouseLeft]', target: screen.getByTestId('block-titre') })
  expect(screen.getByLabelText('Gauche (mm)')).toHaveValue(120)
  screen.getByRole('application').focus()
  await userEvent.keyboard('{ArrowRight}{ArrowRight}')
  expect(screen.getByLabelText('Gauche (mm)')).toHaveValue(122)
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  const put = calls.find((c) => c.method === 'PUT')!
  expect(put.body.parametres).toEqual({ facture_titre: 'FACTURE EXPORT' })
  expect(put.body.mise_en_page.blocks.find((b: { id: string }) => b.id === 'titre').x).toBe(122)
  expect(await screen.findByText('Modèle enregistré')).toBeInTheDocument()
})

test('a layout without the lines table is refused before saving', async () => {
  const calls = mockApi({ 'GET /api/modeles-document': LIST, 'GET /api/modeles-document/disposition-standard': STANDARD })
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: /Export/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Dessiner la mise en page' }))
  await userEvent.pointer({ keys: '[MouseLeft]', target: await screen.findByTestId('block-lignes') })
  // The lines table cannot be removed from the panel…
  expect(screen.queryByRole('button', { name: 'Retirer' })).not.toBeInTheDocument()
  await userEvent.pointer({ keys: '[MouseLeft]', target: screen.getByTestId('block-titre') })
  await userEvent.click(screen.getByRole('button', { name: 'Retirer' }))
  expect(screen.queryByTestId('block-titre')).not.toBeInTheDocument()
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)
})
