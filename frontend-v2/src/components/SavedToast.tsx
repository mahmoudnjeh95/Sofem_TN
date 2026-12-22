import { useEffect, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { useT } from '../i18n'
import { onSaved, type Saved } from '../lib/saved'

/** Time the page has to show its own message before this one is considered. */
export const SETTLE_MS = 600
export const SHOW_MS = 4000

// The page's own result messages: success banners, and the red ones that mean "not all of it worked".
const banners = () => [...document.querySelectorAll<HTMLElement>('[role=status], [role=alert]')]
  .filter((el) => !el.closest('[data-toast]') && /\b(bg-success-bg|text-success|bg-danger-bg)\b/.test(el.className))
const onScreen = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return r.bottom >= 0 && r.top <= window.innerHeight }

/**
 * One confirmation for every action. A page that shows its own message keeps it: this one stays quiet while
 * that message is on screen, repeats it when it is scrolled out of sight, and says "Saved" when there is none.
 */
export function SavedToast() {
  const { t } = useT()
  const [text, setText] = useState('')

  useEffect(() => {
    let settle: ReturnType<typeof setTimeout> | undefined
    let hide: ReturnType<typeof setTimeout> | undefined
    let before = new Map<HTMLElement, string>()
    let last: Saved | null = null
    const show = () => {
      settle = undefined
      const fresh = banners().filter((el) => before.get(el) !== el.textContent)
      if (fresh.some((el) => el.className.includes('bg-danger-bg'))) return
      if (fresh.some(onScreen)) return
      const own = fresh[0]?.textContent?.trim()
      const done = t(last?.method === 'DELETE' ? 'toast.deleted' : 'toast.saved')
      setText(own || (last?.numero ? `${done} — ${last.numero}` : done))
      clearTimeout(hide)
      hide = setTimeout(() => setText(''), SHOW_MS)
    }
    const off = onSaved((s) => {
      // Several writes in a row (a bulk action) give one message; compare with the screen before the first.
      if (!settle) { before = new Map(banners().map((el) => [el, el.textContent ?? ''])); setText('') }
      else clearTimeout(settle)
      last = s
      settle = setTimeout(show, SETTLE_MS)
    })
    return () => { off(); clearTimeout(settle); clearTimeout(hide) }
  }, [t])

  return (
    <div data-toast role="status" className="pointer-events-none fixed inset-x-4 bottom-4 z-[90] flex justify-center">
      {text && (
        <p className="anim-scale-in flex max-w-xl items-center gap-2 rounded-xl border border-success bg-success-bg px-4 py-3 font-medium text-success shadow-2xl">
          <CheckCircle2 size={18} aria-hidden className="shrink-0" />{text}
        </p>
      )}
    </div>
  )
}
