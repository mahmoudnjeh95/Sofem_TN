import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataTable } from './DataTable'
import type { Col, Facet } from './tableLogic'

type R = { id: number; name: string; amount: number; city: string }
const rows: R[] = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, name: `Client ${String(i + 1).padStart(2, '0')}`, amount: (i * 37) % 100, city: i % 2 ? 'Tunis' : 'Sfax' }))
const cols: Col<R>[] = [
  { id: 'name', header: 'Nom', accessor: (r) => r.name },
  { id: 'amount', header: 'Montant', accessor: (r) => r.amount, numeric: true },
  { id: 'city', header: 'Ville', accessor: (r) => r.city },
]
const facets: (Facet<R> & { label: string })[] = [{ id: 'city', label: 'Ville', accessor: (r) => r.city }]

const mount = (extra = {}) => render(<DataTable id="t" rows={rows} columns={cols} getRowId={(r) => r.id} facets={facets} {...extra} />)
const bodyRows = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')
beforeEach(() => localStorage.clear())

test('shows the first page of 25 rows', () => {
  mount()
  expect(bodyRows().length).toBe(25)
  expect(screen.getByText('Page 1 sur 3')).toBeInTheDocument()
})
test('next page shows the next rows', async () => {
  const u = userEvent.setup()
  mount()
  await u.click(screen.getByRole('button', { name: 'Page suivante' }))
  expect(within(bodyRows()[0]).getByText('Client 26')).toBeInTheDocument()
})
test('clicking a header sorts and sets aria-sort; second click reverses', async () => {
  const u = userEvent.setup()
  mount()
  await u.click(screen.getByRole('button', { name: 'Montant' }))
  expect(screen.getByRole('columnheader', { name: /Montant/ })).toHaveAttribute('aria-sort', 'ascending')
  expect(within(bodyRows()[0]).getAllByRole('cell')[1]).toHaveTextContent('0')
  await u.click(screen.getByRole('button', { name: 'Montant' }))
  expect(screen.getByRole('columnheader', { name: /Montant/ })).toHaveAttribute('aria-sort', 'descending')
})
test('search filters rows and resets to page 1', async () => {
  const u = userEvent.setup()
  mount()
  await u.click(screen.getByRole('button', { name: 'Page suivante' }))
  await u.type(screen.getByPlaceholderText('Rechercher dans le tableau…'), 'client 07')
  expect(bodyRows().length).toBe(1)
  expect(screen.getByText('Page 1 sur 1')).toBeInTheDocument()
})
test('facet dropdown filters rows', async () => {
  const u = userEvent.setup()
  mount()
  await u.click(screen.getByLabelText('Ville'))
  await u.click(screen.getByRole('option', { name: 'Tunis' }))
  expect(screen.getByText('30 lignes')).toBeInTheDocument()
})
test('column chooser hides a column and remembers it', async () => {
  const u = userEvent.setup()
  const { unmount } = mount()
  await u.click(screen.getByRole('button', { name: 'Colonnes' }))
  await u.click(screen.getByRole('checkbox', { name: 'Ville' }))
  expect(screen.queryByRole('columnheader', { name: /Ville/ })).toBeNull()
  unmount()
  mount()
  expect(screen.queryByRole('columnheader', { name: /Ville/ })).toBeNull()
})
test('empty and filtered-empty states give direction', async () => {
  const u = userEvent.setup()
  const { unmount } = mount({ rows: [] })
  expect(screen.getByText('Aucune ligne à afficher')).toBeInTheDocument()
  unmount()
  mount()
  await u.type(screen.getByPlaceholderText('Rechercher dans le tableau…'), 'zzzz')
  expect(screen.getByText('Aucun résultat pour ces filtres')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Réinitialiser les filtres' }))
  expect(bodyRows().length).toBe(25)
})
test('row click reports the row', async () => {
  const u = userEvent.setup()
  const onRowClick = vi.fn()
  mount({ onRowClick })
  await u.click(within(bodyRows()[0]).getByText('Client 01'))
  expect(onRowClick).toHaveBeenCalledWith(rows[0])
})
test('loading shows a busy table instead of the empty message', () => {
  mount({ rows: [], loading: true })
  expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByText('Aucune ligne à afficher')).toBeNull()
})

test('facet options can be shown with a display format', async () => {
  const u = userEvent.setup()
  const fmt: (Facet<R> & { label: string; format?: (v: string | number) => string })[] = [{ id: 'city', label: 'Ville', accessor: (r) => r.city, format: (v) => `Ville ${v}` }]
  mount({ facets: fmt })
  await u.click(screen.getByLabelText('Ville'))
  expect(screen.getByRole('option', { name: 'Ville Tunis' })).toBeInTheDocument()
  await u.click(screen.getByRole('option', { name: 'Ville Tunis' }))
  expect(screen.getByText('30 lignes')).toBeInTheDocument()
})
test('an empty list says what to do next and offers the action', () => {
  render(<DataTable id="e" rows={[]} columns={cols} getRowId={(r) => r.id} empty={{ text: 'Aucun client.', action: <button type="button">Ajouter un premier client</button> }} />)
  expect(screen.getByText('Aucun client.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Ajouter un premier client' })).toBeInTheDocument()
})
test('codes and document numbers use the monospace font', () => {
  type C = { id: number; code: string; nom: string }
  render(<DataTable id="m" rows={[{ id: 1, code: 'MAT-002', nom: 'Acier' }]} columns={[{ id: 'code', header: 'Code', accessor: (r: C) => r.code }, { id: 'nom', header: 'Nom', accessor: (r: C) => r.nom }]} getRowId={(r) => r.id} />)
  expect(screen.getByText('MAT-002').closest('td')).toHaveClass('num')
  expect(screen.getByText('Acier').closest('td')).not.toHaveClass('num')
})

test('coming back to the list finds the same search, filter and page; another user starts afresh', async () => {
  const u = userEvent.setup()
  localStorage.setItem('token', 'x'); localStorage.setItem('username', 'sami')
  let v = mount()
  await u.type(screen.getByRole('textbox', { name: /Rechercher/ }), 'Client')
  await u.click(screen.getByRole('button', { name: 'Page suivante' }))
  v.unmount(); v = mount()
  expect(screen.getByRole('textbox', { name: /Rechercher/ })).toHaveValue('Client')
  expect(screen.getByText('Page 2 sur 3')).toBeInTheDocument()
  v.unmount(); v = mount({ initialFacets: { city: 'Sfax' } }) // a link with its own filter
  expect(screen.getByRole('textbox', { name: /Rechercher/ })).toHaveValue('')
  expect(screen.getByText('Page 1 sur 2')).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: 'Réinitialiser les filtres' }))
  expect(screen.getByText('Page 1 sur 3')).toBeInTheDocument()
  await u.type(screen.getByRole('textbox', { name: /Rechercher/ }), 'Client 1')
  v.unmount(); localStorage.setItem('username', 'leila'); mount()
  expect(screen.getByRole('textbox', { name: /Rechercher/ })).toHaveValue('')
})
