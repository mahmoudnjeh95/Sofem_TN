import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './api'

export function createQueryClient(opts: { retry?: false } = {}) {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Retry only what can change by itself: no answer at all (network) or a gateway / waking server
        // (502–504). A 4xx or a 500 is the same on every try: show it at once instead of after ~7 s.
        retry: opts.retry === false ? false : (count: number, err: unknown) =>
          count < 2 && (!(err instanceof ApiError) || [502, 503, 504].includes(err.status)),
      },
    },
  })
}
