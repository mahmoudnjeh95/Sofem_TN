import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../test/mockApi'
import * as session from '../../lib/api'
import { PriceChange } from './PriceChange'

const as = (role: string) => vi.spyOn(session, 'getSession').mockReturnValue({ role } as ReturnType<typeof session.getSession>)
const R = { mode: 'DIRECT', ancien_prix: 125, nouveau_prix: 110.5, factures_conservees: ['FAC-2026-001'], documents: [{ type: 'COMMANDE', id: 40, numero: 'CMD-0040', ancien_ttc: 301.475, nouveau_ttc: 266.7 }] }
const mount = (onDone = vi.fn()) => { renderWithProviders(<PriceChange source="commande" lineId={1} label="Axe" price={125} onDone={onDone} />); return onDone }
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

test.each(['FINANCE', 'SUPERVISOR', 'CHEF_ATELIER'])('%s sees no pencil', (role) => {
  as(role); mount()
  expect(screen.queryByRole('button')).toBeNull()
})
test('shows the effect first, needs a reason, then sends the price it showed', async () => {
  as('MANAGER')
  const u = userEvent.setup()
  const calls = mockApi({ 'POST /api/prix-vente/commande/1': R, 'POST /api/prix-vente/commande/1/apercu': R })
  const done = mount()
  await u.click(screen.getByRole('button', { name: 'Modifier le prix : Axe' }))
  const ok = screen.getByRole('button', { name: 'Appliquer le nouveau prix' })
  await u.type(screen.getByLabelText(/Nouveau prix/), '110,5')
  const effect = await screen.findByTestId('price-effect')
  expect(effect).toHaveTextContent('CMD-0040'); expect(effect).toHaveTextContent('FAC-2026-001')
  expect(ok).toBeDisabled()
  await u.type(screen.getByLabelText(/Motif/), 'Remise accordée')
  await u.click(ok)
  await waitFor(() => expect(done).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 100))
  expect(calls).toHaveLength(2) // one preview, one change: saving does not ask for the preview again
  expect(calls.at(0)!.path).toMatch(/apercu$/) // the address that never shows a "saved" message
  expect(calls.at(0)!.body).toEqual({ prix_unitaire_ht: 110.5 })
  expect(calls.find((c) => !c.path.endsWith('apercu'))!.body).toEqual({ prix_unitaire_ht: 110.5, motif: 'Remise accordée', ancien_prix: 125 })
})
test('a refusal is shown and nothing can be confirmed', async () => {
  as('ADMIN')
  const u = userEvent.setup()
  mockApi({ 'POST /api/prix-vente/commande/1/apercu': () => fail(409, 'Ligne entièrement facturée') })
  mount()
  await u.click(screen.getByRole('button'))
  await u.type(screen.getByLabelText(/Nouveau prix/), '99'); await u.type(screen.getByLabelText(/Motif/), 'Remise accordée')
  expect(await screen.findByRole('alert')).toHaveTextContent('Ligne entièrement facturée')
  expect(screen.getByRole('button', { name: 'Appliquer le nouveau prix' })).toBeDisabled()
})
