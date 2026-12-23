import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { isoToday } from '../../../lib/dates'
import { DepartDialog } from './DepartDialog'
import type { Employe } from './api'

afterEach(() => vi.unstubAllGlobals())
test('a departure needs a reason, is sent once and tells what is left to do', async () => {
  const u = userEvent.setup()
  const done = vi.fn()
  const calls = mockApi({ 'POST /api/paie/employes/4/depart': { cloture: true, comptes_fermes: ['ali'], a_faire: ['Avances à récupérer'] } })
  renderWithProviders(<DepartDialog emp={{ id: 4, nom: 'Trabelsi', prenom: 'Ali' } as Employe} motifs={[{ value: 'DEMISSION', label: 'Démission' }]} onClose={() => {}} onDone={done} />)
  const ok = await screen.findByRole('button', { name: 'Enregistrer le départ' })
  expect(ok).toBeDisabled()
  await u.click(screen.getByLabelText(/Motif de sortie/)); await u.click(await screen.findByRole('option', { name: 'Démission' }))
  await u.click(ok)
  await waitFor(() => expect(done).toHaveBeenCalledWith(expect.stringMatching(/Départ de Trabelsi Ali enregistré.*Compte de connexion fermé : ali/), 'Avances à récupérer'))
  expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ date_sortie: isoToday(), motif_sortie: 'DEMISSION' }])
})
