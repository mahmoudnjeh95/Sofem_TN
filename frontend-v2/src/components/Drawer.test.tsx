import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Drawer } from './Drawer'

test('renders title, content and footer when open', () => {
  render(<Drawer open onOpenChange={() => {}} title="Devis DV-1" footer={<button>Valider</button>}><p>contenu</p></Drawer>)
  expect(screen.getByRole('dialog', { name: 'Devis DV-1' })).toBeInTheDocument()
  expect(screen.getByText('contenu')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Valider' })).toBeInTheDocument()
})
test('Escape and the close button request close', async () => {
  const u = userEvent.setup()
  const onOpenChange = vi.fn()
  render(<Drawer open onOpenChange={onOpenChange} title="T"><p>x</p></Drawer>)
  await u.keyboard('{Escape}')
  expect(onOpenChange).toHaveBeenCalledWith(false)
  await u.click(screen.getByRole('button', { name: 'Fermer' }))
  expect(onOpenChange).toHaveBeenCalledTimes(2)
})
test('renders nothing when closed', () => {
  render(<Drawer open={false} onOpenChange={() => {}} title="T"><p>x</p></Drawer>)
  expect(screen.queryByRole('dialog')).toBeNull()
})
