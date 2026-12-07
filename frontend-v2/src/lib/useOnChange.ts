import { useState } from 'react'

/**
 * Runs `apply` during render, on the first render and whenever one of `deps` changes (compared with Object.is).
 * This is React's "adjust state when an input changes" pattern: the state it sets is applied before the
 * screen updates, without the extra render pass (and flash of stale state) a useEffect would cause.
 * `deps` must be stable between renders (state, query data, ids), never an array or object built during render.
 */
export function useOnChange(deps: readonly unknown[], apply: () => void) {
  const [prev, setPrev] = useState<readonly unknown[] | null>(null)
  if (prev === null || prev.length !== deps.length || deps.some((d, i) => !Object.is(d, prev[i]))) {
    setPrev(deps)
    apply()
  }
}
