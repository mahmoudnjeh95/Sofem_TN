import type React from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockApi, renderWithProviders } from '../test/mockApi'
import { BCFormPage } from './achats/BCFormPage'
import { FAFormPage } from './achats/FAFormPage'
import { RFQFormPage } from './achats/RFQFormPage'
import { FactureFormPage } from './factures/FactureFormPage'

beforeEach(() => { localStorage.clear(); mockApi({}) })
afterEach(() => vi.unstubAllGlobals())

// Every form autosaves its header (not only the lines), offers it back on return and restores it.
const CASES: [string, () => React.ReactElement, string, string][] = [
  ['purchase order', () => <BCFormPage />, 'po-notes', 'bc:new'],
  ['supplier invoice', () => <FAFormPage />, 'fa-notes', 'purchase-invoice:new'],
  ['price request', () => <RFQFormPage />, 'rfq-notes', 'rfq:new'],
  ['sales invoice', () => <FactureFormPage />, 'f-notes', 'invoice:new'],
]
test.each(CASES)('%s: header fields are autosaved and restored', async (_n, Page, notesId, key) => {
  const u = userEvent.setup()
  const first = renderWithProviders(<Page />)
  fireEvent.change(first.container.querySelector(`#${notesId}`)!, { target: { value: 'Livrer avant lundi' } })
  await waitFor(() => expect(localStorage.getItem(`sofem-draft:${key}`)).toContain('Livrer avant lundi'), { timeout: 3000 })
  first.unmount()

  const again = renderWithProviders(<Page />)
  await u.click(await screen.findByRole('button', { name: 'Restaurer le brouillon' }))
  expect((again.container.querySelector(`#${notesId}`) as HTMLTextAreaElement).value).toBe('Livrer avant lundi')
  expect(screen.queryByRole('button', { name: 'Restaurer le brouillon' })).toBeNull()
})
