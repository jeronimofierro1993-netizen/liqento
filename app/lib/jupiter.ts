import { VersionedTransaction } from '@solana/web3.js'
import { Buffer } from 'buffer'
import { jupiter, type JupiterQuote } from './jupiter-quote'
export { getQuote, routeLabel, type JupiterQuote } from './jupiter-quote'

/** Builds the swap transaction for a quote. Nothing is sent: the wallet still has to sign it. */
export async function buildSwapTransaction({ quote, userPublicKey }: { quote: JupiterQuote; userPublicKey: string }) {
  const swap = await jupiter<{ lastValidBlockHeight: number; simulationError: unknown; swapTransaction: string }>(
    '/swap',
    {
      body: JSON.stringify({ dynamicComputeUnitLimit: true, quoteResponse: quote, userPublicKey }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    },
  )
  return {
    lastValidBlockHeight: swap.lastValidBlockHeight,
    transaction: VersionedTransaction.deserialize(new Uint8Array(Buffer.from(swap.swapTransaction, 'base64'))),
  }
}
