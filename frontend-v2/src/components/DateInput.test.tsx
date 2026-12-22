import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { DateInput } from './DateInput'
import { isoToDisplay, parseDateText } from './dateText'

test('dates are shown and typed as jj/mm/aaaa whatever the browser language', () => {
  expect(isoToDisplay('2026-11-29')).toBe('29/11/2026')
  expect(parseDateText('29/11/2026')).toBe('2026-11-29')
  expect(parseDateText('29.11.26')).toBe('2026-11-29')
  expect(parseDateText('29112026')).toBe('2026-11-29')
  expect(parseDateText('2026-11-29')).toBe('2026-11-29')
  expect(parseDateText('31/02/2026')).toBeNull()
  expect(parseDateText('')).toBe('')
})
test('typing a French date hands an ISO date to the form', async () => {
  const u = userEvent.setup()
  const seen: string[] = []
  function H() { const [v, setV] = useState('2026-01-05'); return <label>Date<DateInput value={v} onChange={(e) => { seen.push(e.target.value); setV(e.target.value) }} /></label> }
  render(<H />)
  const input = screen.getByLabelText('Date')
  expect(input).toHaveValue('05/01/2026')
  await u.clear(input)
  await u.type(input, '14/07/2027')
  await u.tab()
  expect(seen.at(-1)).toBe('2027-07-14')
  expect(input).toHaveValue('14/07/2027')
})

test('a date that cannot be read stays on screen, marked invalid', async () => {
  const u = userEvent.setup()
  const onChange = vi.fn()
  render(<DateInput aria-label="d" value="2026-05-01" onChange={onChange} />)
  const input = screen.getByLabelText('d')
  await u.clear(input)
  await u.type(input, '31/02/2027')
  await u.tab()
  expect(input).toHaveValue('31/02/2027')
  expect(input).toHaveAttribute('aria-invalid', 'true')
})
