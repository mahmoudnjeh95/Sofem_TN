import { prefersReducedMotion, useCountUp } from '../lib/motion'

/** A number that counts up to its value when it appears or changes (plain text under reduced motion). */
export function CountUp({ value, format = (n) => String(Math.round(n)) }: { value: number; format?: (n: number) => string }) {
  const v = useCountUp(value)
  if (prefersReducedMotion()) return <>{format(value)}</>
  // Screen readers get the final value only, not every intermediate frame.
  return (
    <>
      <span aria-hidden>{format(v)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  )
}
