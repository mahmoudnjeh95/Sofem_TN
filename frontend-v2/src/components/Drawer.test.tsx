import { SmartSelect } from './smart-select'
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
test('text typed outside a form is not thrown away without asking', async () => {
  const u = userEvent.setup()
  const onOpenChange = vi.fn()
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  render(<Drawer open onOpenChange={onOpenChange} title="T"><input aria-label="note" /></Drawer>)
  await u.type(screen.getByLabelText('note'), 'abc')
  await u.click(screen.getByRole('button', { name: 'Fermer' }))
  expect(ask).toHaveBeenCalled()
  expect(onOpenChange).not.toHaveBeenCalled()
  // Emptied again (e.g. after the panel saved it): nothing left to lose.
  ask.mockClear()
  await u.clear(screen.getByLabelText('note'))
  await u.click(screen.getByRole('button', { name: 'Fermer' }))
  expect(ask).not.toHaveBeenCalled()
  expect(onOpenChange).toHaveBeenCalledWith(false)
  ask.mockRestore()
})

test('a list as first field is focused but stays closed until used', async () => {
  render(<Drawer open title="T" onOpenChange={() => {}}><form><SmartSelect ariaLabel="Type" options={[{ value: 'a', label: 'Alpha' }]} value={null} onChange={() => {}} /></form></Drawer>)
  const field = screen.getByRole('combobox')
  expect(field).toHaveFocus()
  expect(screen.queryByRole('listbox')).toBeNull()
  await userEvent.click(field)
  expect(screen.getByRole('listbox')).toBeInTheDocument()
})
