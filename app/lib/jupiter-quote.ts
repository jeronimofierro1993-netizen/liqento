import { AppConfig } from '@/constants/app-config'

export type JupiterQuote = {
  inAmount: string
  inputMint: string
  otherAmountThreshold: string
  outAmount: string
  outputMint: string
  priceImpactPct: string
  routePlan: { swapInfo: { label: string } }[]
  slippageBps: number
}

export async function jupiter<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${AppConfig.jupiterUrl}${path}`, init)
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(body?.error ?? `Jupiter request failed (${response.status})`)
  }
  return body as T
}

export function getQuote(
  { amount, inputMint, outputMint }: { amount: string; inputMint: string; outputMint: string },
  init?: Pick<RequestInit, 'signal' | 'cache' | 'credentials' | 'redirect' | 'referrerPolicy'>,
) {
  const params = new URLSearchParams({ amount, inputMint, outputMint, slippageBps: String(AppConfig.slippageBps) })
  return jupiter<JupiterQuote>(`/quote?${params}`, init)
}

export function routeLabel(quote: JupiterQuote) {
  return [...new Set(quote.routePlan.map((step) => step.swapInfo.label))].join(' → ')
}
