import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fail, mockApi, renderWithProviders } from '../../../test/mockApi'
import { ImportPage, type Analyse, type Entite } from './ImportPage'

const col = (cle: string, libelle: string, obligatoire = false) => ({ cle, libelle, obligatoire, aide: '', exemple: '' })
const ENTITES: Entite[] = [
  { cle: 'clients', libelle: 'Clients', autorise: true, colonnes: [col('nom', 'Nom', true), col('matricule_fiscal', 'Matricule fiscal')] },
  { cle: 'fournisseurs', libelle: 'Fournisseurs', autorise: false, colonnes: [col('nom', 'Nom', true)] },
  { cle: 'materiaux', libelle: 'Articles de stock', autorise: true, colonnes: [col('nom', 'Désignation', true), col('stock_actuel', 'Stock initial')] },
]
const ANALYSE: Analyse = {
  lignes: [
    { ligne: 2, statut: 'CREER', message: null, valeurs: { nom: 'Import Alpha' } },
    { ligne: 3, statut: 'ERREUR', message: 'Délai de paiement (jours) : « trente » n\'est pas un nombre', valeurs: { nom: 'Import Beta' } },
    { ligne: 4, statut: 'EXISTE', message: 'Client existant CLI-001 — Société X (même nom)', valeurs: { nom: 'Société X' } },
  ],
  resume: { CREER: 1, EXISTE: 1, ERREUR: 1 },
  colonnes_ignorees: ['Colonne inconnue'],
}
const xlsx = () => new File(['PK'], 'clients.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
afterEach(() => vi.unstubAllGlobals())

test('only the imports open to the role are offered; the columns are listed', async () => {
  mockApi({ 'GET /api/import/entites': ENTITES })
  renderWithProviders(<ImportPage />)
  const tabs = await screen.findByRole('tablist', { name: 'Que voulez-vous importer ?' })
  expect(within(tabs).getAllByRole('tab').map((x) => x.textContent)).toEqual(['Clients', 'Articles de stock'])
  expect(screen.getByText('Matricule fiscal')).toBeInTheDocument()
})

test('a file is checked row by row first, then only the valid new rows are imported', async () => {
  const u = userEvent.setup()
  const calls = mockApi({
    'GET /api/import/entites': ENTITES,
    'POST /api/import/clients/analyser': ANALYSE,
    'POST /api/import/clients/importer': { resume: { crees: 1, ignores: 1, erreurs: 1 }, erreurs: [{ ligne: 3, message: 'Délai invalide' }] },
  })
  renderWithProviders(<ImportPage />)
  expect(await screen.findByRole('button', { name: 'Vérifier le fichier' })).toBeDisabled()
  await u.upload(screen.getByLabelText('Fichier à importer'), xlsx())
  await u.click(screen.getByRole('button', { name: 'Vérifier le fichier' }))
  const preview = await screen.findByRole('region', { name: 'Vérification ligne par ligne' })
  expect(within(preview).getByText('1 à créer')).toBeInTheDocument()
  expect(within(preview).getByText('1 erreur')).toBeInTheDocument()
  expect(within(preview).getByText(/Colonne inconnue/)).toBeInTheDocument()
  expect(within(preview).getByText(/« trente » n'est pas un nombre/)).toBeInTheDocument()
  expect(calls.filter((c) => c.path === '/api/import/clients/importer')).toHaveLength(0)
  await u.click(within(preview).getByRole('checkbox'))
  expect(within(preview).queryByText('Import Alpha')).toBeNull()
  await u.click(within(preview).getByRole('button', { name: 'Importer 1 ligne' }))
  const done = await screen.findByRole('region', { name: 'Import terminé' })
  expect(done).toHaveTextContent('1 créée, 1 déjà présente, 1 erreur.')
  expect(done).toHaveTextContent('Ligne 3 — Délai invalide')
  const sent = calls.find((c) => c.path === '/api/import/clients/importer')
  expect((sent!.body as { fichier: File }).fichier.name).toBe('clients.xlsx')
})

test('a file the server refuses shows its reason', async () => {
  const u = userEvent.setup()
  mockApi({ 'GET /api/import/entites': ENTITES, 'POST /api/import/materiaux/analyser': () => fail(400, 'Colonne(s) obligatoire(s) absente(s) : Désignation') })
  renderWithProviders(<ImportPage />)
  await u.click(await screen.findByRole('tab', { name: 'Articles de stock' }))
  await u.upload(screen.getByLabelText('Fichier à importer'), xlsx())
  await u.click(screen.getByRole('button', { name: 'Vérifier le fichier' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Colonne(s) obligatoire(s) absente(s) : Désignation')
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Vérification ligne par ligne' })).toBeNull())
})

test('unpaid invoices show the amount as understood, and the rejected rows can be downloaded', async () => {
  const u = userEvent.setup()
  URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn()
  const calls = mockApi({
    'GET /api/import/entites': [{ cle: 'soldes_clients', libelle: 'x', autorise: true, colonnes: [col('nom', 'Client', true)] }],
    'POST /api/import/soldes_clients/analyser': { lignes: [
      { ligne: 2, statut: 'CREER', message: null, valeurs: { nom: 'Alpha', montant: 1428.5, reference: 'F-1', date_facture: '2025-11-15' } },
      { ligne: 3, statut: 'ERREUR', message: 'Client introuvable', valeurs: { nom: 'Beta' } }], resume: { CREER: 1, EXISTE: 0, ERREUR: 1 }, colonnes_ignorees: [] },
    'POST /api/import/soldes_clients/rejets': 'PK',
  })
  renderWithProviders(<ImportPage />)
  await screen.findByRole('tab', { name: 'Factures clients non payées' })
  await u.upload(screen.getByLabelText('Fichier à importer'), xlsx())
  await u.click(screen.getByRole('button', { name: 'Vérifier le fichier' }))
  expect((await screen.findByText(/F-1 · 15\/11\/2025/)).textContent).toMatch(/1\D?428,500/)
  await u.click(screen.getByRole('button', { name: 'Télécharger les lignes à corriger (1)' }))
  await waitFor(() => expect(calls.some((c) => c.path.endsWith('/rejets'))).toBe(true))
  expect((calls.at(-1)!.body as { motifs: string }).motifs).toBe('[{"ligne":3,"message":"Client introuvable"}]')
})
