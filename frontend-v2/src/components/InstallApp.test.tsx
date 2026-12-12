import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { initPwa } from '../lib/pwa'
import { InstallApp } from './InstallApp'

initPwa()
const realUA = navigator.userAgent
const setUA = (ua: string) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true })
afterEach(() => setUA(realUA))

test('a browser that cannot install shows nothing', () => {
  render(<InstallApp />)
  expect(screen.queryByRole('button')).toBeNull()
})

test('on iPhone the button explains Share > Add to Home Screen', async () => {
  setUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')
  render(<InstallApp />)
  await userEvent.click(screen.getByRole('button', { name: "Installer l'application" }))
  expect(await screen.findByText(/Sur l'écran d'accueil/)).toBeInTheDocument()
})

test("on Android the button opens the browser's install dialog, then disappears", async () => {
  const prompt = vi.fn(() => Promise.resolve())
  render(<InstallApp />)
  const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) })
  act(() => { window.dispatchEvent(offer) })
  await userEvent.click(screen.getByRole('button', { name: "Installer l'application" }))
  expect(prompt).toHaveBeenCalledOnce()
  expect(offer.defaultPrevented).toBe(true)
  await act(async () => { window.dispatchEvent(new Event('appinstalled')) })
  expect(screen.queryByRole('button')).toBeNull()
})
