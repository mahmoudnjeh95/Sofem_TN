import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../../auth/AuthProvider'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { CalendarPage } from './CalendarPage'


const NOV = new Date(2026, 10, 15)
const ROUTES = {
  'GET /api/of': [
    { id: 1, numero: 'OF-2026-0001', statut: 'IN_PROGRESS', priorite: 'URGENT', produit_nom: 'Bague bronze', client_nom: 'STEG', quantite: 40, date_echeance: '2026-11-20' },
  ],
  'GET /api/achats/da': [{ id: 2, numero: 'DA-2026-0002', statut: 'PENDING', description: 'Tôle inox 2 mm', date_besoin: '2026-11-20' }],
  'GET /api/achats/bc': [{ id: 3, numero: 'BC-2026-0003', statut: 'ENVOYE', fournisseur: 'Acier SA', date_livraison_prevue: '2026-11-30' }],
  'GET /api/achats/br': [{ id: 4, numero: 'BR-2026-0004', statut: 'COMPLET', fournisseur: 'Acier SA', bc_numero: 'BC-2026-0003', date_reception: '2026-11-02' }],
  'GET /api/qualite/controles': [{ id: 5, cq_numero: 'CQ-0005', statut: 'CONFORME', produit_nom: 'Bague bronze', of_numero: 'OF-2026-0001', date_control: '2026-11-21' }],
  'GET /api/maintenance': [{ id: 6, om_numero: 'OM-2026-0006', titre: 'Graissage Tour CNC', statut: 'PLANIFIE', machine_nom: 'Tour CNC', date_planifiee: '2026-11-22' }],
  'GET /api/planning': [{ id: 7, of_numero: 'OF-2026-0001', machine_nom: 'Tour CNC', statut: 'PLANIFIE', type: 'PRODUCTION', date_debut: '2026-11-20T08:00:00', date_fin: '2026-11-20T10:00:00' }],
}

function setup(role = 'ADMIN', routes: Record<string, unknown> = {}, now: Date = NOV) {
  localStorage.setItem('token', 't')
  localStorage.setItem('role', role)
  const calls = mockApi({ ...ROUTES, ...routes })
  renderWithProviders(<AuthProvider><CalendarPage now={now} /></AuthProvider>)
  return calls
}

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

const heading = () => screen.getByRole('heading', { level: 2 })
/** Waits until the API data has been drawn (the grid renders before the data arrives). */
const ready = () => screen.findAllByText(/OF-2026-0001/)
const dialog = () => within(screen.getByRole('dialog'))

test('shows each event on its local day, from the API dates', async () => {
  setup()
  await ready()
  const day20 = screen.getByTestId('day-2026-11-20')
  expect(within(day20).getByText('DA-2026-0002')).toBeInTheDocument()
  expect(within(day20).getAllByText(/OF-2026-0001/).length).toBe(2) // the OF and its planning slot
  expect(within(screen.getByTestId('day-2026-11-30')).getByText('BC-2026-0003')).toBeInTheDocument()
  expect(within(screen.getByTestId('day-2026-11-02')).getByText('BR-2026-0004')).toBeInTheDocument()
})

test('asks the backend for up to 500 OFs and the purchasing lists', async () => {
  const calls = setup()
  await ready()
  expect(calls.find((c) => c.path === '/api/of')!.url).toContain('limit=500')
  expect(calls.some((c) => c.path === '/api/achats/bc')).toBe(true)
})

test('previous, next and today move the month; December rolls into January', async () => {
  const u = userEvent.setup()
  setup('ADMIN', {}, new Date(2026, 11, 3))
  await screen.findByTestId('day-2026-12-03')
  expect(heading()).toHaveTextContent('Décembre 2026')
  await u.click(screen.getByRole('button', { name: 'Mois suivant' }))
  expect(heading()).toHaveTextContent('Janvier 2027')
  await u.click(screen.getByRole('button', { name: 'Mois précédent' }))
  await u.click(screen.getByRole('button', { name: 'Mois précédent' }))
  expect(heading()).toHaveTextContent('Novembre 2026')
  await u.click(screen.getByRole('button', { name: 'Aujourd’hui' }))
  expect(heading()).toHaveTextContent('Décembre 2026')
})

test('month boundary: the 28 February event is not repeated in March, and 1 March belongs to March only', async () => {
  const u = userEvent.setup()
  setup('ADMIN', {
    'GET /api/of': [
      { id: 8, numero: 'OF-2026-0008', statut: 'DRAFT', produit_nom: 'Fin de mois', date_echeance: '2026-02-28' },
      { id: 9, numero: 'OF-2026-0009', statut: 'DRAFT', produit_nom: 'Début de mois', date_echeance: '2026-03-01' },
    ],
  }, new Date(2026, 1, 10))
  expect(await screen.findByText('OF-2026-0008')).toBeInTheDocument()
  expect(within(screen.getByTestId('day-2026-02-28')).getByText('OF-2026-0008')).toBeInTheDocument()
  expect(screen.queryByText('OF-2026-0009')).not.toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Mois suivant' }))
  expect(heading()).toHaveTextContent('Mars 2026')
  expect(within(screen.getByTestId('day-2026-03-01')).getByText('OF-2026-0009')).toBeInTheDocument()
  expect(screen.queryByText('OF-2026-0008')).not.toBeInTheDocument()
  expect(screen.queryByTestId('day-2026-02-28')).not.toBeInTheDocument()
})

test('type chips hide and show events; maintenance and QC start hidden', async () => {
  const u = userEvent.setup()
  setup()
  await ready()
  expect(screen.queryByText('OM-2026-0006')).not.toBeInTheDocument()
  expect(screen.queryByText('CQ-0005')).not.toBeInTheDocument()
  const maint = screen.getByRole('button', { name: /^Maintenance/ })
  expect(maint).toHaveAttribute('aria-pressed', 'false')
  await u.click(maint)
  expect(screen.getByText('OM-2026-0006')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: /^Demandes d’achat/ }))
  expect(screen.queryByText('DA-2026-0002')).not.toBeInTheDocument()
})

test('clicking an event opens a drawer with its details and a link to the v2 page', async () => {
  const u = userEvent.setup()
  setup()
  await u.click(await screen.findByRole('button', { name: 'Ordre de fabrication OF-2026-0001' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  expect(dialog().getByText('STEG')).toBeInTheDocument()
  expect(dialog().getByText('40')).toBeInTheDocument()
  expect(dialog().getByText('En cours')).toBeInTheDocument()
  expect(dialog().getByRole('link', { name: 'Ouvrir le document' })).toHaveAttribute('href', '/production/work-orders/1')
})

test('a delivery order links to its purchase order page', async () => {
  const u = userEvent.setup()
  setup()
  await u.click(await screen.findByRole('button', { name: 'Bon de commande BC-2026-0003' }))
  expect(await dialog().findByRole('link', { name: 'Ouvrir le document' })).toHaveAttribute('href', '/purchasing/orders/3')
})

test('the agenda view lists the month day by day and says when it is empty', async () => {
  const u = userEvent.setup()
  setup()
  await ready()
  await u.click(screen.getByRole('button', { name: 'Agenda' }))
  expect(screen.getByRole('button', { name: 'Agenda' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByTestId('day-2026-11-20')).not.toBeInTheDocument()
  expect(screen.getByText('Tôle inox 2 mm')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Mois suivant' }))
  expect(await screen.findByText('Aucun événement ce mois-ci.')).toBeInTheDocument()
})

test('a role without access is not asked for the restricted lists, and the chips say why', async () => {
  const calls = setup('FINANCE')
  await ready()
  expect(calls.some((c) => c.path === '/api/qualite/controles' || c.path === '/api/maintenance' || c.path === '/api/planning')).toBe(false)
  expect(screen.getByRole('button', { name: /^Maintenance/ })).toBeDisabled()
  expect(screen.getByText(/Non accessible avec votre rôle : .*Planification/)).toBeInTheDocument()
})

test('a 403 on a list the role should see disables that type and names it', async () => {
  setup('ADMIN', { 'GET /api/achats/bc': () => fail(403, 'Accès refusé') })
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('Bons de commande')
  expect(screen.queryByText('BC-2026-0003')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Bons de commande/ })).toBeDisabled()
})

test('another failure offers a retry that asks again', async () => {
  const u = userEvent.setup()
  let fails = true
  const calls = setup('ADMIN', { 'GET /api/achats/da': () => (fails ? fail(500, 'Erreur serveur') : []) })
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('Demandes d’achat')
  fails = false
  await u.click(within(alert).getByRole('button', { name: 'Réessayer' }))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(calls.filter((c) => c.path === '/api/achats/da').length).toBeGreaterThanOrEqual(2)
})

test('on a phone the calendar opens on the agenda, and the month grid is one tap away', async () => {
  const real = window.matchMedia
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
  try {
    const u = userEvent.setup()
    setup()
    expect(await screen.findByText('Tôle inox 2 mm')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Agenda' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByTestId('day-2026-11-20')).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Mois' }))
    expect(screen.getByTestId('day-2026-11-20')).toBeInTheDocument()
  } finally {
    window.matchMedia = real
  }
})

test.each([['SUPERVISOR', true, true, true], ['CHEF_ATELIER', true, true, true], ['QUALITY_MANAGER', true, false, false], ['WAREHOUSE_MANAGER', false, false, false]])(
  '%s is asked for exactly the lists the server opens to that role', async (role, qc, maint, slot) => {
    const calls = setup(role)
    await ready()
    const asked = (p: string) => calls.some((c) => c.path === p)
    expect([asked('/api/qualite/controles'), asked('/api/maintenance'), asked('/api/planning')]).toEqual([qc, maint, slot])
  })
