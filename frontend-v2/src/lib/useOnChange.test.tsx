import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import { useOnChange } from './useOnChange'

function Probe({ k, data }: { k: number; data: object }) {
  const [runs, setRuns] = useState(0)
  useOnChange([k, data], () => setRuns((n) => n + 1))
  return <p>runs {runs}</p>
}

test('runs on mount and only when an input changes (by identity), never looping', () => {
  const data = { a: 1 }
  const { rerender } = render(<Probe k={1} data={data} />)
  expect(screen.getByText('runs 1')).toBeInTheDocument()
  rerender(<Probe k={1} data={data} />)
  expect(screen.getByText('runs 1')).toBeInTheDocument()
  rerender(<Probe k={2} data={data} />)
  expect(screen.getByText('runs 2')).toBeInTheDocument()
  rerender(<Probe k={2} data={{ a: 1 }} />)
  expect(screen.getByText('runs 3')).toBeInTheDocument()
})
