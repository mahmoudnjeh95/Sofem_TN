import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './api'

export function createQueryClient(opts: { retry?: false } = {}) {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Retry only transient failures; 4xx (auth, validation, permissions) will not change on retry.
        retry: opts.retry === false ? false : (count: number, err: unknown) => !(err instanceof ApiError && err.status < 500) && count < 2,
      },
    },
  })
}
