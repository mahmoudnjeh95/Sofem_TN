import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { LineGrid, type GridCol } from './LineGrid'

type L = { p: number | null; d: string; q?: number; pr?: number }
const PRODUCTS = [
  { value: 1, label: 'Axe Ø120', hint: 'AX-120' },
  { value: 2, label: 'Plaque acier', hint: 'PL-1' },
]
const cols: GridCol<L>[] = [
  { id: 'p', header: 'Article', kind: 'select', value: (l) => l.p, options: PRODUCTS, ariaLabel: 'Article' },
  { id: 'd', header: 'Désignation', kind: 'text', value: (l) => l.d, ariaLabel: 'Désignation' },
  { id: 'q', header: 'Qté', kind: 'number', align: 'right', value: (l) => l.q, ariaLabel: 'Qté' },
  { id: 'pr', header: 'Prix', kind: 'number', align: 'right', value: (l) => l.pr, ariaLabel: 'Prix' },
  { id: 't', header: 'Total', kind: 'readonly', align: 'right', value: (l) => (l.q ?? 0) * (l.pr ?? 0) },
]
const blank = (): L => ({ p: null, d: '' })

function Harness({ initial = [blank()], auto, fixed }: { initial?: L[]; auto?: (i: number, c: string) => boolean; fixed?: boolean }) {
  const [rows, setRows] = useState<L[]>(initial)
  return (
    <LineGrid
      rows={rows}
      columns={cols}
      isAuto={auto}
      fixedRows={fixed}
      addLabel="Ajouter une ligne"
      removeLabel="Supprimer la ligne"
      onAdd={() => setRows((r) => [...r, blank()])}
      onRemove={(i) => setRows((r) => (r.length > 1 ? r.filter((_, j) => j !== i) : r))}
      onCell={(i, c, v) => setRows((r) => r.map((l, j) => (j === i ? { ...l, [c]: v } : l)))}
    />
  )
}
beforeEach(() => localStorage.clear())
const cell = (r: number, name: string) => within(screen.getAllByRole('row')[r + 1]).getByLabelText(name)

test('renders a bordered table with a numbered row gutter and a computed readonly column', () => {
  render(<Harness initial={[{ p: null, d: 'A', q: 2, pr: 10 }, blank()]} />)
  expect(screen.getAllByRole('row')).toHaveLength(3)
  expect(screen.getByRole('columnheader', { name: 'Total' })).toBeInTheDocument()
  expect(within(screen.getAllByRole('row')[1]).getByText('20')).toBeInTheDocument()
  expect(within(screen.getAllByRole('row')[2]).getByText('2', { selector: '[data-gutter]' })).toBeInTheDocument()
})
test('Enter moves to the same column on the next row', async () => {
  const u = userEvent.setup()
  render(<Harness initial={[blank(), blank()]} />)
  await u.click(cell(0, 'Désignation'))
  await u.keyboard('{Enter}')
  expect(cell(1, 'Désignation')).toHaveFocus()
})
test('Enter on the last row adds a row and focuses the same column in it', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(cell(0, 'Désignation'))
  await u.keyboard('{Enter}')
  expect(screen.getAllByRole('row')).toHaveLength(3)
  expect(cell(1, 'Désignation')).toHaveFocus()
})
test('ArrowDown/ArrowUp move between rows in number cells without changing the value', async () => {
  const u = userEvent.setup()
  render(<Harness initial={[{ p: null, d: '', q: 5 }, { p: null, d: '', q: 7 }]} />)
  await u.click(cell(0, 'Qté'))
  await u.keyboard('{ArrowDown}')
  expect(cell(1, 'Qté')).toHaveFocus()
  expect(cell(1, 'Qté')).toHaveValue('7')
  await u.keyboard('{ArrowUp}')
  expect(cell(0, 'Qté')).toHaveFocus()
  expect(cell(0, 'Qté')).toHaveValue('5')
})
test('Ctrl+Delete removes the current row, the last remaining row stays', async () => {
  const u = userEvent.setup()
  render(<Harness initial={[{ p: null, d: 'un' }, { p: null, d: 'deux' }]} />)
  await u.click(cell(0, 'Désignation'))
  await u.keyboard('{Control>}{Delete}{/Control}')
  expect(screen.getAllByRole('row')).toHaveLength(2)
  expect(cell(0, 'Désignation')).toHaveValue('deux')
  await u.keyboard('{Control>}{Delete}{/Control}')
  expect(screen.getAllByRole('row')).toHaveLength(2)
})
test('the row button removes that row', async () => {
  const u = userEvent.setup()
  render(<Harness initial={[{ p: null, d: 'un' }, { p: null, d: 'deux' }]} />)
  await u.click(screen.getAllByRole('button', { name: 'Supprimer la ligne' })[0])
  expect(cell(0, 'Désignation')).toHaveValue('deux')
})
test('pasting a block from Excel fills cells right and down and adds rows', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(cell(0, 'Désignation'))
  await u.paste('Boulon\t10\t1,5\nÉcrou\t20\t1 234,50')
  expect(screen.getAllByRole('row')).toHaveLength(3)
  expect(cell(0, 'Désignation')).toHaveValue('Boulon')
  expect(cell(0, 'Qté')).toHaveValue('10')
  expect(cell(0, 'Prix')).toHaveValue('1,5')
  expect(cell(1, 'Désignation')).toHaveValue('Écrou')
  expect((cell(1, 'Prix') as HTMLInputElement).value.replace(/\s/g, '')).toBe('1234,5') // shown as 1 234,5
})
test('pasted article codes resolve to the dropdown value; unknown ones are ignored', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(cell(0, 'Article'))
  await u.paste('ax-120\nzzz')
  expect(cell(0, 'Article')).toHaveValue('Axe Ø120')
  expect(cell(1, 'Article')).toHaveValue('')
})
test('a plain single value paste is left to the browser', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(cell(0, 'Désignation'))
  await u.paste('juste du texte')
  expect(screen.getAllByRole('row')).toHaveLength(2)
  expect(cell(0, 'Désignation')).toHaveValue('juste du texte')
})
test('auto-filled cells are marked', () => {
  render(<Harness auto={(i, c) => i === 0 && c === 'pr'} />)
  expect(cell(0, 'Prix').closest('td')).toHaveAttribute('data-auto', 'true')
  expect(cell(0, 'Qté').closest('td')).not.toHaveAttribute('data-auto')
})
test('the add button appends a row', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
  expect(screen.getAllByRole('row')).toHaveLength(3)
})
test('Tab walks across the cells of a row in reading order', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(cell(0, 'Article'))
  await u.tab()
  expect(cell(0, 'Désignation')).toHaveFocus()
  await u.tab()
  expect(cell(0, 'Qté')).toHaveFocus()
})

test('blank cells in a pasted block leave existing values alone', async () => {
  const u = userEvent.setup()
  render(<Harness initial={[{ p: null, d: 'garde-moi', q: 4, pr: 9 }]} />)
  await u.click(cell(0, 'Désignation'))
  await u.paste('	7	')
  expect(cell(0, 'Désignation')).toHaveValue('garde-moi')
  expect(cell(0, 'Qté')).toHaveValue('7')
  expect(cell(0, 'Prix')).toHaveValue('9')
})

test('fixed rows: no add or remove controls, Enter at the last row does not create a line, Ctrl+Delete does nothing', async () => {
  const u = userEvent.setup()
  render(<Harness fixed initial={[{ p: null, d: 'un' }, { p: null, d: 'deux' }]} />)
  expect(screen.queryByRole('button', { name: 'Ajouter une ligne' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Supprimer la ligne' })).toBeNull()
  await u.click(cell(1, 'Désignation'))
  await u.keyboard('{Enter}')
  await u.keyboard('{Control>}{Delete}{/Control}')
  expect(screen.getAllByRole('row')).toHaveLength(3)
})

test('the table minimum width can be lowered for narrow containers such as drawers', () => {
  render(<LineGrid rows={[blank()]} columns={cols} addLabel="a" removeLabel="r" minWidth="min-w-[480px]" onAdd={() => {}} onRemove={() => {}} onCell={() => {}} />)
  expect(screen.getByRole('table').className).toContain('min-w-[480px]')
  expect(screen.getByRole('table').className).not.toContain('min-w-[820px]')
})

test('cells can be marked as "best" (e.g. the cheapest offer) without being marked auto', () => {
  render(<LineGrid rows={[blank()]} columns={cols} addLabel="a" removeLabel="r" isBest={(i, c) => i === 0 && c === 'pr'} onAdd={() => {}} onRemove={() => {}} onCell={() => {}} />)
  expect(cell(0, 'Prix').closest('td')).toHaveAttribute('data-best', 'true')
  expect(cell(0, 'Prix').closest('td')).not.toHaveAttribute('data-auto')
  expect(cell(0, 'Qté').closest('td')).not.toHaveAttribute('data-best')
})
test('a French decimal comma is kept: 1250,5 is 1 250.5, not 12 505', async () => {
  const u = userEvent.setup()
  render(<Harness initial={[{ p: null, d: 'A', q: 2 }]} />)
  await u.click(cell(0, 'Prix'))
  await u.keyboard('1250,5')
  expect(cell(0, 'Prix')).toHaveValue('1250.5')
  expect(within(screen.getAllByRole('row')[1]).getByText('2501')).toBeInTheDocument()
})

describe('on a phone', () => {
  const real = window.matchMedia
  beforeEach(() => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
  })
  afterEach(() => { window.matchMedia = real })

  test('shows each line as a card with labelled fields, and adds, edits and removes lines', async () => {
    const user = userEvent.setup()
    render(<Harness initial={[{ p: null, d: 'A', q: 2, pr: 10 }]} />)
    const cards = screen.getByTestId('line-cards')
    expect(screen.queryByRole('table')).toBeNull()
    expect(within(cards).getByText('Total')).toBeInTheDocument()
    expect(within(cards).getByText('20')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
    expect(within(cards).getAllByRole('listitem')).toHaveLength(2)
    const qty = within(within(cards).getAllByRole('listitem')[1]).getByLabelText('Qté')
    await user.type(qty, '3')
    expect(qty).toHaveValue('3')
    await user.click(within(within(cards).getAllByRole('listitem')[1]).getByRole('button', { name: 'Supprimer la ligne' }))
    expect(within(cards).getAllByRole('listitem')).toHaveLength(1)
  })
})
