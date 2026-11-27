import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import { FAC_DETAIL } from './facturesFixtures'
import { FactureDetailPage } from './FactureDetailPage'

const Where = () => <span data-testid="loc">{useLocation().pathname}</span>
const mount = () => renderWithProviders(<><Routes><Route path="/sales/invoices/:id" element={<FactureDetailPage />} /><Route path="*" element={<p>ailleurs</p>} /></Routes><Where /></>, '/sales/invoices/21')
beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('shows lines, VAT summary, totals, balance and source delivery notes', async () => {
  mockApi({ 'GET /api/factures/21': FAC_DETAIL })
  mount()
  expect(await screen.findByRole('heading', { name: /FAC-0021/ })).toBeInTheDocument()
  expect(screen.getByText('Axe transmission Ø120')).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Récapitulatif TVA' })).toHaveTextContent('47,975')
  expect(screen.getByTestId('total-ttc').textContent).toMatch(/301[,.]475/)
  expect(screen.getByTestId('remaining').textContent).toMatch(/301[,.]475/)
  expect(screen.getAllByText('BL-0010').length).toBeGreaterThan(0)
})
test('a draft can be issued', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/factures/21': FAC_DETAIL, 'PUT /api/factures/21/statut': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Émettre la facture' }))
  await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ statut: 'ENVOYEE' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Facture émise')
})
test('an approval or validation refusal on issue is shown to the user', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures/21': FAC_DETAIL, 'PUT /api/factures/21/statut': () => fail(409, 'Approbation requise au-delà de 5 000 TND') })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Émettre la facture' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Approbation requise')
})
test('an issued invoice has no issue button, shows payment progress and explains where to collect', async () => {
  mockApi({ 'GET /api/factures/21': { ...FAC_DETAIL, statut: 'PARTIELLE', montant_paye: 100, reste_a_payer: 201.475 } })
  mount()
  await screen.findByRole('heading', { name: /FAC-0021/ })
  expect(screen.queryByRole('button', { name: 'Émettre la facture' })).toBeNull()
  expect(screen.getByText('Partiellement payée')).toBeInTheDocument()
  expect(screen.getByTestId('remaining').textContent).toMatch(/201[,.]475/)
  expect(screen.getByText('Les règlements s’enregistrent depuis les créances clients.')).toBeInTheDocument()
})
test('deleting a draft needs confirmation and returns to the list', async () => {
  const u = userEvent.setup()
  const calls = mockApi({ 'GET /api/factures/21': FAC_DETAIL, 'DELETE /api/factures/21': { ok: true } })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Supprimer le brouillon' }))
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await u.click(screen.getByRole('button', { name: 'Confirmer' }))
  await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sales/invoices'))
})
test('an issued invoice is cancelled, and the server refusal for credit notes is shown', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/factures/21': { ...FAC_DETAIL, statut: 'ENVOYEE' }, 'DELETE /api/factures/21': () => fail(409, 'Cette facture a des avoirs ou un abandon: annulez-les d’abord') })
  mount()
  await u.click(await screen.findByRole('button', { name: 'Annuler la facture' }))
  await u.click(screen.getByRole('button', { name: 'Confirmer' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('avoirs')
})
test('a cancelled invoice offers no actions', async () => {
  mockApi({ 'GET /api/factures/21': { ...FAC_DETAIL, statut: 'ANNULEE' } })
  mount()
  await screen.findByRole('heading', { name: /FAC-0021/ })
  for (const n of ['Émettre la facture', 'Annuler la facture', 'Supprimer le brouillon']) expect(screen.queryByRole('button', { name: n })).toBeNull()
})
test('a missing invoice says so with a way back', async () => {
  mockApi({ 'GET /api/factures/21': () => fail(404, 'Facture introuvable') })
  mount()
  expect(await screen.findByText('Facture introuvable')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Retour aux factures' })).toHaveAttribute('href', '/sales/invoices')
})
