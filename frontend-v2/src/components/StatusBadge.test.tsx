import { render, screen } from '@testing-library/react'
import { StatusBadge } from './StatusBadge'

test('shows the translated label', () => {
  render(<StatusBadge kind="devis" value="ENVOYE" />)
  expect(screen.getByText('Envoyé')).toBeInTheDocument()
})
test('success statuses use the success tone, failures the danger tone', () => {
  const { rerender } = render(<StatusBadge kind="devis" value="ACCEPTE" />)
  expect(screen.getByText('Accepté').className).toMatch(/text-success/)
  rerender(<StatusBadge kind="devis" value="REFUSE" />)
  expect(screen.getByText('Refusé').className).toMatch(/text-danger/)
})
test('unknown status renders the raw value neutrally', () => {
  render(<StatusBadge kind="devis" value="BIZARRE" />)
  expect(screen.getByText('BIZARRE').className).toMatch(/text-muted/)
})
test('empty value renders nothing', () => {
  const { container } = render(<StatusBadge kind="devis" value="" />)
  expect(container).toBeEmptyDOMElement()
})

test('the legacy English status CANCELLED reads as Annulé in the danger tone (purchase orders and delivery notes)', () => {
  const { rerender } = render(<StatusBadge kind="bc" value="CANCELLED" />)
  expect(screen.getByText('Annulé').className).toMatch(/text-danger/)
  rerender(<StatusBadge kind="bl" value="CANCELLED" />)
  expect(screen.getByText('Annulé').className).toMatch(/text-danger/)
})
