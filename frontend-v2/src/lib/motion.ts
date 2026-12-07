import { useEffect, useRef, useState } from 'react'

/** True when the user asked for less motion (and in unit tests, so values are final at once). */
export const prefersReducedMotion = () =>
  import.meta.env.MODE === 'test' ||
  (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)

/** Adds `is-visible` to an element with class `reveal` once it scrolls into view. */
export function useReveal<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined' || prefersReducedMotion()) { el.classList.add('is-visible'); return }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target) }
    }, { threshold: 0.15 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return ref
}

/** Animates a number from its previous value to `target` (ease-out, `ms` long). Instant under reduced motion. */
export function useCountUp(target: number, ms = 900): number {
  const [value, setValue] = useState(() => (prefersReducedMotion() ? target : 0))
  const from = useRef(0)
  useEffect(() => {
    if (!Number.isFinite(target)) return
    if (prefersReducedMotion() || typeof requestAnimationFrame === 'undefined') {
      from.current = target
      const id = setTimeout(() => setValue(target), 0)
      return () => clearTimeout(id)
    }
    const start = performance.now()
    const a = from.current
    let raf = 0
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / ms)
      const eased = 1 - Math.pow(1 - k, 3)
      setValue(a + (target - a) * eased)
      if (k < 1) raf = requestAnimationFrame(tick)
      else from.current = target
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return value
}
