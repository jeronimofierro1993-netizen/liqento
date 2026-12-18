import { useQuery } from '@tanstack/react-query'
import { POOL_MAX_AGE_MS, POOL_REFRESH_MS, recentRead } from '../lib/liquidity'
import { SOL_USDC_WHIRLPOOL } from '../lib/orca-pool'
import { whirlpool } from './data'

export function useOrca(enabled: boolean) {
  const pool = useQuery({
    queryKey: ['orca-current', SOL_USDC_WHIRLPOOL],
    queryFn: ({ signal }) => whirlpool({ signal }),
    enabled,
    retry: false,
    refetchInterval: POOL_REFRESH_MS,
    refetchIntervalInBackground: false,
    staleTime: POOL_MAX_AGE_MS,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })
  const market =
    enabled &&
    !pool.isStale &&
    !pool.isError &&
    !pool.isPaused &&
    pool.data &&
    recentRead(pool.data.ts, POOL_MAX_AGE_MS)
      ? pool.data
      : undefined
  return { pool, market }
}
