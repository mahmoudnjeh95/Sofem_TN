// Install from the browser (PWA): service worker registration and the "Install the app" prompt.
import { useSyncExternalStore } from 'react'

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Already running as an installed app (home-screen icon), not in a browser tab. */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** iPhone/iPad: no install prompt there, the user adds the app from Safari's Share menu. */
export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  // iPadOS 13+ reports itself as a Mac: tell it apart by its touch screen.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

/** Call once at start-up: catches the browser's install offer (it fires only once, early). */
export function initPwa(): void {
  if (typeof window === 'undefined') return
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallPromptEvent; emit() })
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; emit() })
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {})
      // Ask the browser to keep the saved app files instead of clearing them when space runs low
      // (granted automatically to installed apps; a refusal changes nothing).
      navigator.storage?.persist?.().catch(() => false)
    })
  }
}

export type InstallState = 'installed' | 'prompt' | 'ios' | 'unavailable'

function snapshot(): InstallState {
  if (installed || isStandalone()) return 'installed'
  if (deferred) return 'prompt'
  if (isIos()) return 'ios'
  return 'unavailable'
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, snapshot, () => 'unavailable')
}

/** Shows the browser's own install dialog (Android, Chrome/Edge on a computer). */
export async function promptInstall(): Promise<void> {
  const e = deferred
  if (!e) return
  await e.prompt()
  await e.userChoice.catch(() => undefined)
  deferred = null
  emit()
}
