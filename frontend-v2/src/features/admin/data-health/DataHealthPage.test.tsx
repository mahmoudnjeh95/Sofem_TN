import { screen } from '@testing-library/react'
import { mockApi, renderWithProviders } from '../../../test/mockApi'
import { DataHealthPage } from './DataHealthPage'

const empty = { total: 0, lignes: [] }
const base = {
  clients_doublons: { total: 1, groupes: [{ motif: 'NOM', cle: 'etoile', ids: [1, 2], noms: ['Étoile', 'etoile'] }] },
  fournisseurs_doublons: { total: 0, groupes: [] },
  clients_sans_mf: { total: 1, lignes: [{ id: 7, nom: 'Client sans MF' }] },
  fournisseurs_sans_mf: empty, factures_sans_client: empty,
  factures_sans_lignes: { total: 60, lignes: [{ id: 3, numero: 'FAC-2026-003', client_nom: 'ACME', date_facture: '2026-02-01' }] },
  resume: { problemes: 62, erreurs: [] },
}

test('shows duplicates, missing tax ids and incomplete invoices, read-only', async () => {
  mockApi({ 'GET /api/admin/data-health': base })
  renderWithProviders(<DataHealthPage />)
  expect(await screen.findByText(/Points à vérifier : 62/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Étoile (#1)' })).toHaveAttribute('href', '/sales/customers/1')
  expect(screen.getByRole('link', { name: 'etoile (#2)' })).toHaveAttribute('href', '/sales/customers/2')
  expect(screen.getByText('Client sans MF')).toBeInTheDocument()
  expect(screen.getByText('FAC-2026-003')).toBeInTheDocument()
  expect(screen.getByText(/Liste tronquée : 60 au total/)).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
})

test('reports skipped checks and the all-clear state', async () => {
  mockApi({ 'GET /api/admin/data-health': { ...base, clients_doublons: { total: 0, groupes: [] }, clients_sans_mf: empty, factures_sans_lignes: empty, resume: { problemes: 0, erreurs: ['factures_sans_lignes'] } } })
  renderWithProviders(<DataHealthPage />)
  expect(await screen.findByText('Aucun problème détecté')).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('factures_sans_lignes')
})

test('lists open logins of operators who left and hourly operators without a rate', async () => {
  mockApi({ 'GET /api/admin/data-health': { ...base,
    operateurs_partis_compte_ouvert: { total: 1, lignes: [{ id: 21, numero: 'asalah', nom: 'Ali Ben Salah' }] },
    operateurs_sans_taux: { total: 1, lignes: [{ id: 5, nom: 'Sami Trabelsi' }] } } })
  renderWithProviders(<DataHealthPage />)
  expect(await screen.findByRole('link', { name: 'asalah' })).toHaveAttribute('href', '/admin/users')
  expect(screen.getByText('Ali Ben Salah')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: /Comptes ouverts d’opérateurs partis/ })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: /sans taux/ })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '#5' })).toHaveAttribute('href', '/people/operators')
})
