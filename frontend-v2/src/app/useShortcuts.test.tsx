import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { newPathFor, NEW_ROUTES, useShortcuts } from './useShortcuts'

function Probe({ fns }: { fns: { onSearch: () => void; onNew: () => void; onHelp: () => void } }) {
  useShortcuts(fns)
  return <input aria-label="field" />
}

test('/, N and ? trigger their action, but not while typing', async () => {
  const u = userEvent.setup()
  const fns = { onSearch: vi.fn(), onNew: vi.fn(), onHelp: vi.fn() }
  render(<Probe fns={fns} />)
  await u.keyboard('/n?')
  expect(fns.onSearch).toHaveBeenCalledTimes(1)
  expect(fns.onNew).toHaveBeenCalledTimes(1)
  expect(fns.onHelp).toHaveBeenCalledTimes(1)
  await u.click(screen.getByLabelText('field'))
  await u.keyboard('/n?')
  expect(fns.onSearch).toHaveBeenCalledTimes(1)
  await u.keyboard('{Control>}n{/Control}')
  expect(fns.onNew).toHaveBeenCalledTimes(1)
})

test('newPathFor only offers real creation routes', () => {
  expect(newPathFor('/sales/quotes/', NEW_ROUTES)).toBe('/sales/quotes/new')
  expect(newPathFor('/sales/customers', NEW_ROUTES)).toBeNull()
})
