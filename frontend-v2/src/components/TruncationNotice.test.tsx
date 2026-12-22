import { act, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { render } from '@testing-library/react'
import { TruncationNotice } from './TruncationNotice'
import { reportTruncated } from '../lib/truncation'

function Page() {
  const go = useNavigate()
  return <><TruncationNotice /><button type="button" onClick={() => go('/other')}>go</button></>
}
const mount = () => render(<MemoryRouter initialEntries={['/list']}><Routes><Route path="*" element={<Page />} /></Routes></MemoryRouter>)

test('says when a list on the page is incomplete, with the real total', () => {
  mount()
  expect(screen.queryByRole('status')).toBeNull()
  act(() => reportTruncated({ path: '/api/achats/br', total: 1342 }))
  expect(screen.getByRole('status')).toHaveTextContent('/api/achats/br')
  expect(screen.getByRole('status')).toHaveTextContent('1342')
})

test('one line per list, and the notice does not follow the user to another page', async () => {
  mount()
  act(() => { reportTruncated({ path: '/api/a', total: 5 }); reportTruncated({ path: '/api/a', total: 6 }); reportTruncated({ path: '/api/b', total: null }) })
  expect(screen.getByRole('status').querySelectorAll('p')).toHaveLength(2)
  await act(async () => { screen.getByRole('button', { name: 'go' }).click() })
  expect(screen.queryByRole('status')).toBeNull()
})
