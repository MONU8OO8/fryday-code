/**
 * The one query cache. Data stays fresh for 30 s on its own; liveSync.ts marks it stale the
 * moment core says it changed, so most reloads come from events, not timers. A 4xx is not
 * retried (asking again gives the same answer); a dropped connection is, twice.
 */

import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './apiError';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
    mutations: { retry: false },
  },
});
