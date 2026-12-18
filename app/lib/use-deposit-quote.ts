import { useQuery } from '@tanstack/react-query'
import { AppConfig } from '../constants/app-config'
import { getQuote } from './jupiter-quote'
import { QUOTE_MAX_AGE_MS, referenceOutput } from './liquidity'
import { SOL, USDC } from './tokens'

// An optional comparison with Jupiter. All amounts, slippage and execution are reviewed again on Orca.
export function useDepositQuote(amount: string | undefined) {
  return useQuery({
    queryKey: ['orca-reference', amount],
    enabled: !!amount,
    queryFn: async ({ signal }) => {
      if (!amount) throw Error('Missing amount')
      const expected = { inputMint: USDC.mint, outputMint: SOL.mint, amount, slippageBps: AppConfig.slippageBps }
      const response = await getQuote(expected, {
        signal,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      })
      return referenceOutput(response, expected)
    },
    gcTime: 0,
    staleTime: QUOTE_MAX_AGE_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
}
