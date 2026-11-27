import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Dashboard } from './Dashboard'

test('the placeholder dashboard says its figures are sample data', () => {
  render(<MemoryRouter><Dashboard /></MemoryRouter>)
  expect(screen.getByRole('note')).toHaveTextContent('Données d’exemple')
})
