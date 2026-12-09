import type { ReactNode } from 'react'
import { prefersReducedMotion, useCountUp } from '../lib/motion'

/**
 * A number that counts up to its value when it appears or changes (plain text under reduced motion).
 * `render` draws the formatted text (e.g. with a smaller unit); screen readers always get the plain text.
 */
export function CountUp({ value, format = (n) => String(Math.round(n)), render }: { value: number; format?: (n: number) => string; render?: (text: string) => ReactNode }) {
  const v = useCountUp(value)
  const still = prefersReducedMotion()
  if (still && !render) return <>{format(value)}</>
  // Screen readers get the final value as plain text only: not every intermediate frame, nor the styled pieces.
  return (
    <>
      <span aria-hidden>{render ? render(format(still ? value : v)) : format(v)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  )
}
