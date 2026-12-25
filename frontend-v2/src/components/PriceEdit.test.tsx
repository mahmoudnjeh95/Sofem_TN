import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { setLang } from '../i18n'
import { mockApi, renderWithProviders } from '../test/mockApi'
import { onNotice, type Notice } from '../lib/saved'
import { PriceEdit } from './PriceEdit'

const URL = '/api/commandes-client/3/lignes/8/prix'
const as = (role: string) => { localStorage.setItem('token', 'x'); localStorage.setItem('role', role) }
const refuse = (body: unknown) => () => new Response(JSON.stringify(body), { status: 409, headers: { 'content-type': 'application/json' } })
beforeEach(() => { setLang('fr'); as('MANAGER') })
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })
const show = () => renderWithProviders(<PriceEdit url={URL} price={100} label="Bride" catalogue />)
async function type(price: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Changer le prix : Bride' }))
  const box = screen.getByLabelText(/Nouveau prix/)
  await userEvent.clear(box); await userEvent.type(box, price)
}

test('sends the price and names every document that changed', async () => {
  const calls = mockApi({ [`PUT ${URL}`]: { prix: 90.5, documents: [{ type: 'OF', id: 1, numero: 'OF-1' }, { type: 'FACTURE', id: 2, numero: 'PROV-2' }], non_modifies: [] } })
  const said: Notice[] = []; const off = onNotice((n) => said.push(n))
  show(); await type('90,5')
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ prix: 90.5 })
  expect(said).toEqual([{ type: 'page', text: 'Prix changé sur OF-1, PROV-2.' }]); off()
})
test('an issued invoice is changed by a manager, after a warning and with a reason', async () => {
  const refusal = { detail: { code: 'FACTURE_EMISE', error: 'Déjà facturé sur FAC-1', factures: ['FAC-1'] } }
  const calls = mockApi({ [`PUT ${URL}`]: refuse(refusal) })
  show(); await type('80')
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByRole('status')).toHaveTextContent('FAC-1')
  await userEvent.click(screen.getByRole('button', { name: 'Modifier la facture émise' }))
  expect(screen.getByRole('alert')).toHaveTextContent('motif')
  expect(calls).toHaveLength(1)
  await userEvent.type(screen.getByLabelText(/Motif/), 'Geste commercial')
  await userEvent.click(screen.getByRole('button', { name: 'Modifier la facture émise' }))
  await waitFor(() => expect(calls).toHaveLength(2))
  expect(calls[1].body).toEqual({ prix: 80, motif: 'Geste commercial', emises: true })
})
test('finance is told to ask a manager', async () => {
  as('FINANCE')
  mockApi({ [`PUT ${URL}`]: refuse({ detail: { code: 'FACTURE_EMISE', error: 'Seul un Manager', factures: ['FAC-1'] } }) })
  show(); await type('80')
  expect(screen.queryByRole('checkbox')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Seul un Manager')
})
