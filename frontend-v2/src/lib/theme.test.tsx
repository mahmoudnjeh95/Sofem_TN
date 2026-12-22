import { act, render, screen } from '@testing-library/react'
import { ThemeProvider } from './theme'
import { useTheme } from './themeContext'

function Probe() {
  const { theme, resolved, setTheme } = useTheme()
  return (
    <div>
      <span data-testid="t">{theme}</span>
      <span data-testid="r">{resolved}</span>
      <button onClick={() => setTheme('light')}>light</button>
    </div>
  )
}

beforeEach(() => localStorage.clear())

test('setTheme persists and sets data-theme on html', () => {
  render(<ThemeProvider><Probe /></ThemeProvider>)
  act(() => screen.getByText('light').click())
  expect(localStorage.getItem('sofem-theme')).toBe('light')
  expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  expect(screen.getByTestId('r').textContent).toBe('light')
})

test('restores saved theme on mount', () => {
  localStorage.setItem('sofem-theme', 'light')
  render(<ThemeProvider><Probe /></ThemeProvider>)
  expect(screen.getByTestId('t').textContent).toBe('light')
})

test('injects no inline <style>: the token stylesheet is built, so a strict style-src (no unsafe-inline) holds', () => {
  render(<ThemeProvider><Probe /></ThemeProvider>)
  render(<ThemeProvider><Probe /></ThemeProvider>)
  expect(document.querySelectorAll('style#sofem-tokens').length).toBe(0)
  expect(document.querySelectorAll('style').length).toBe(0)
})
