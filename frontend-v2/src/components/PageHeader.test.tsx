import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '../test/mockApi'
import { PageHeader } from './PageHeader'

const actions = (onPdf: () => void, hidden = false) => (
  <>
    {hidden && <button type="button">Caché</button>}
    <button type="button" className="rounded-md bg-accent px-4">Encaisser</button>
    <button type="button" className="rounded-md border">Créer un avoir</button>
    <>
      <button type="button" className="rounded-md border" onClick={onPdf}>PDF</button>
    </>
  </>
)

test('on a computer every action is a visible button', () => {
  renderWithProviders(<PageHeader title="Facture" actions={actions(() => {})} />)
  for (const name of ['Encaisser', 'Créer un avoir', 'PDF']) expect(screen.getByRole('button', { name })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Autres actions' })).toBeNull()
})

describe('on a phone', () => {
  const real = window.matchMedia
  beforeEach(() => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
  })
  afterEach(() => { window.matchMedia = real })

  test('keeps the main action and puts the others under "More actions"; choosing one runs it and closes the menu', async () => {
    const user = userEvent.setup()
    const onPdf = vi.fn()
    renderWithProviders(<PageHeader title="Facture" actions={actions(onPdf)} />)
    expect(screen.getByRole('button', { name: 'Encaisser' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'PDF' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Autres actions' }))
    expect(screen.getByRole('button', { name: 'Créer un avoir' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'PDF' }))
    expect(onPdf).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'Créer un avoir' })).toBeNull()
  })
  test('two actions or fewer stay as buttons', () => {
    renderWithProviders(<PageHeader title="BC" actions={<><button type="button">Envoyer</button><button type="button">PDF</button></>} />)
    expect(screen.getByRole('button', { name: 'PDF' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Autres actions' })).toBeNull()
  })
})
