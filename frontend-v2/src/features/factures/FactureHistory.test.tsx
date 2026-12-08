import { screen, within } from '@testing-library/react'
import { mockApi, renderWithProviders } from '../../test/mockApi'
import { FactureHistory } from './FactureHistory'

test('lists payments, credit notes and the creation, newest first', async () => {
  mockApi({
    'GET /api/factures/3/historique': [
      { type: 'AVOIR', date: '2026-12-07', numero: 'AV-2026-001', montant: 144.228, statut: 'VALIDE', detail: 'Pièce défectueuse' },
      { type: 'ENCAISSEMENT', date: '2026-12-06', numero: 'ENC-2026-001', montant: 100, statut: 'RECU', detail: 'VIREMENT' },
      { type: 'CREATION', date: '2026-12-01T09:30:00', numero: 'FAC-2026-003', montant: 577.912, statut: null, detail: 'Test Admin' },
    ],
  })
  renderWithProviders(<FactureHistory id={3} fmt={(n) => `${Number(n).toFixed(3)} TND`} />)
  const box = await screen.findByRole('region', { name: 'Historique' })
  const items = await within(box).findAllByRole('listitem')
  expect(items).toHaveLength(3)
  expect(items[0]).toHaveTextContent('Avoir imputé')
  expect(items[0]).toHaveTextContent('144.228 TND')
  expect(items[1]).toHaveTextContent('Paiement reçu')
  expect(items[1]).toHaveTextContent('Virement')
  expect(items[2]).toHaveTextContent('Facture créée')
  expect(items[2]).toHaveTextContent('Test Admin')
})
