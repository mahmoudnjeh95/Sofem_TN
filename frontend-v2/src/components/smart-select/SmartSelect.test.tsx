import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { SmartSelect } from './SmartSelect'
import type { Option, Value } from './filterOptions'

const options: Option[] = [
  { value: 1, label: 'Alpha', group: 'A' },
  { value: 2, label: 'Beta', group: 'A' },
  { value: 3, label: 'Gamma', group: 'B' },
]

function Harness({ onCreate, initial = null }: { onCreate?: (q: string) => void; initial?: Value | null }) {
  const [v, setV] = useState<Value | null>(initial)
  return (
    <>
      <SmartSelect id="t" options={options} value={v} onChange={setV} onCreate={onCreate} clearable />
      <span data-testid="val">{String(v)}</span>
      <button>other</button>
    </>
  )
}

beforeEach(() => localStorage.clear())

test('type to filter then Enter selects the first match', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(screen.getByRole('combobox'))
  await u.keyboard('gam{Enter}')
  expect(screen.getByTestId('val').textContent).toBe('3')
  expect(screen.getByRole('combobox')).toHaveValue('Gamma')
})

test('arrow keys move the active option', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(screen.getByRole('combobox'))
  await u.keyboard('{ArrowDown}{Enter}')
  expect(screen.getByTestId('val').textContent).toBe('2')
})

test('Escape closes without changing the value', async () => {
  const u = userEvent.setup()
  render(<Harness initial={1} />)
  await u.click(screen.getByRole('combobox'))
  await u.keyboard('gam{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(screen.getByTestId('val').textContent).toBe('1')
  expect(screen.getByRole('combobox')).toHaveValue('Alpha')
})

test('Tab keeps the current value', async () => {
  const u = userEvent.setup()
  render(<Harness initial={2} />)
  await u.click(screen.getByRole('combobox'))
  await u.keyboard('zzz{Tab}')
  expect(screen.getByTestId('val').textContent).toBe('2')
})

test('zero matches shows create row that calls onCreate with the query', async () => {
  const u = userEvent.setup()
  const onCreate = vi.fn()
  render(<Harness onCreate={onCreate} />)
  await u.click(screen.getByRole('combobox'))
  await u.keyboard('Delta')
  await u.click(screen.getByRole('option', { name: /Delta/ }))
  expect(onCreate).toHaveBeenCalledWith('Delta')
})

test('zero matches without onCreate shows empty message', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(screen.getByRole('combobox'))
  await u.keyboard('zzz')
  expect(screen.getByText('Aucun résultat')).toBeInTheDocument()
})

test('selected option is remembered as recent for next open', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(screen.getByRole('combobox'))
  await u.click(screen.getByRole('option', { name: 'Gamma' }))
  expect(JSON.parse(localStorage.getItem('sofem-recent:t')!)).toEqual([3])
  await u.click(screen.getByRole('button', { name: 'Effacer' }))
  await u.click(screen.getByRole('combobox'))
  expect(screen.getAllByRole('option')[0]).toHaveTextContent('Gamma')
})

test('cell variant renders its list outside clipping containers so grids cannot cut it off', async () => {
  const u = userEvent.setup()
  const onChange = vi.fn()
  render(
    <div style={{ overflow: 'hidden', height: 20 }}>
      <SmartSelect variant="cell" ariaLabel="x" options={options} value={null} onChange={onChange} />
    </div>,
  )
  await u.click(screen.getByRole('combobox'))
  const list = screen.getByRole('listbox')
  expect(list.closest('[style*="overflow"]')).toBeNull()
  expect(list).toHaveStyle({ position: 'absolute' })
  await u.click(screen.getByRole('option', { name: 'Beta' }))
  expect(onChange).toHaveBeenCalledWith(2)
})

test('leaving with a typed new value (Tab) keeps it instead of dropping it', async () => {
  const u = userEvent.setup()
  const created: string[] = []
  render(<Harness onCreate={(q) => created.push(q)} />)
  await u.click(screen.getByRole('combobox'))
  await u.type(screen.getByRole('combobox'), 'Sfax')
  await u.tab()
  expect(created).toEqual(['Sfax'])
})
test('leaving with a typed exact label picks that option', async () => {
  const u = userEvent.setup()
  render(<Harness onCreate={() => {}} />)
  await u.click(screen.getByRole('combobox'))
  await u.type(screen.getByRole('combobox'), 'gamma')
  await u.tab()
  expect(screen.getByTestId('val').textContent).toBe('3')
})
test('without onCreate, leaving with text matching a single option picks it', async () => {
  const u = userEvent.setup()
  render(<Harness />)
  await u.click(screen.getByRole('combobox'))
  await u.type(screen.getByRole('combobox'), 'bet')
  await u.tab()
  expect(screen.getByTestId('val').textContent).toBe('2')
})
