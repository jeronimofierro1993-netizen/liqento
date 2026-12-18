export type PriceBand = { lower: number; upper: number }
type Market = { price: number; scale: number; tickSpacing: number }

export const POOL_REFRESH_MS = 30_000
export const POOL_MAX_AGE_MS = 60_000
export const QUOTE_MAX_AGE_MS = 30_000

export function recentRead(timestamp: number, lifetime: number, now = Date.now()) {
  return timestamp > 0 && now >= timestamp && now - timestamp < lifetime
}

export function previewBudget(text: string) {
  const value = text.trim().replace(',', '.')
  if (!/^\d{1,9}(\.\d{0,6})?$/.test(value) || Number(value) < 1) return null
  return Number(value)
}

export function rangeInput(text: string) {
  const value = text.trim().replace(',', '.')
  return /^\d{1,7}(\.\d{1,6})?$/.test(value) && Number(value) > 0 ? Number(value) : NaN
}

// Round outwards so a valid range never shrinks. Custom inputs are USDC per SOL.
export function alignedRange(market: Market, desired: PriceBand) {
  const { price, scale, tickSpacing } = market
  if (
    ![price, scale, desired.lower, desired.upper].every((n) => Number.isFinite(n) && n > 0) ||
    !Number.isInteger(tickSpacing) ||
    tickSpacing < 1 ||
    desired.lower >= price ||
    desired.upper <= price
  )
    return null
  const steps = (p: number) => Math.log(p / scale) / Math.log(1.0001) / tickSpacing
  const tickLower = Math.floor(steps(desired.lower)) * tickSpacing
  const tickUpper = Math.ceil(steps(desired.upper)) * tickSpacing
  if (tickLower < -443636 || tickUpper > 443636) return null
  const lower = scale * 1.0001 ** tickLower
  const upper = scale * 1.0001 ** tickUpper
  return lower > 0 && lower < price && price < upper ? { lower, upper, tickLower, tickUpper } : null
}

export function pilotRange(market: Market) {
  const range = alignedRange(market, { lower: market.price * 0.8, upper: market.price * 1.25 })
  if (!range) throw Error('Invalid pilot range')
  return range
}

export type PlanMarket = Market & { slot: number; feeRate: number; ts: number; tick: number; sqrtPriceX64: string }
export type RangeChoice = 'standard' | 'narrow' | 'custom'
export function selectedRange(price: number, choice: RangeChoice, floor: string, ceiling: string) {
  if (choice === 'custom') return { lower: rangeInput(floor), upper: rangeInput(ceiling) }
  if (choice === 'narrow') return { lower: price * 0.95, upper: price * 1.05 }
  return { lower: price * 0.8, upper: price * 1.25 }
}

// Information for review, never an instruction to spend. The quote is for the swap component only.
export function planDeposit(market: PlanMarket, input: string, desired: PriceBand, now = Date.now()) {
  const budget = previewBudget(input)
  const bounds = alignedRange(market, desired)
  if (
    !budget ||
    !bounds ||
    !recentRead(market.ts, POOL_MAX_AGE_MS, now) ||
    !Number.isSafeInteger(market.slot) ||
    market.slot <= 0 ||
    market.tickSpacing !== 4 ||
    market.scale !== 1000 ||
    market.feeRate !== 400
  )
    return null
  const { initial } = previewLiquidity(budget, market.price, bounds, market.price)
  // All six USDC decimal places fit safely within the accepted input range.
  const [whole, fraction = ''] = input.trim().replace(',', '.').split('.')
  const total = Number(BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0')))
  const swap = Math.round(initial.sol * market.price * 1_000_000)
  if (!Number.isSafeInteger(swap) || swap < 1 || swap >= total || initial.sol < 1e-9) return null
  return {
    market,
    bounds,
    budget,
    budgetUnits: String(total),
    swapUnits: String(swap),
    swapUsdc: swap / 1e6,
    keepUsdc: (total - swap) / 1e6,
    targetSol: initial.sol,
  }
}
export type DepositPlan = NonNullable<ReturnType<typeof planDeposit>>

export function planCurrent(plan: DepositPlan, latest: PlanMarket | undefined, now = Date.now()) {
  return (
    !!latest &&
    recentRead(plan.market.ts, POOL_MAX_AGE_MS, now) &&
    recentRead(latest.ts, POOL_MAX_AGE_MS, now) &&
    latest.slot >= plan.market.slot &&
    latest.feeRate === plan.market.feeRate &&
    latest.scale === plan.market.scale &&
    latest.tickSpacing === plan.market.tickSpacing &&
    latest.price > plan.bounds.lower &&
    latest.price < plan.bounds.upper
  )
}

type SwapReference = {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  otherAmountThreshold: string
  slippageBps: number
  swapMode?: string
  routePlan: unknown[]
}
export function referenceOutput(
  quote: SwapReference,
  expected: {
    inputMint: string
    outputMint: string
    amount: string
    slippageBps: number
  },
) {
  const units = (s: unknown): s is string =>
    typeof s === 'string' && /^[1-9]\d{0,19}$/.test(s) && BigInt(s) <= 18446744073709551615n
  if (
    !quote ||
    quote.swapMode !== 'ExactIn' ||
    quote.inputMint !== expected.inputMint ||
    quote.outputMint !== expected.outputMint ||
    quote.inAmount !== expected.amount ||
    quote.slippageBps !== expected.slippageBps ||
    !Array.isArray(quote.routePlan) ||
    !quote.routePlan.length ||
    !units(quote.outAmount) ||
    !units(quote.otherAmountThreshold) ||
    BigInt(quote.otherAmountThreshold) > BigInt(quote.outAmount) ||
    BigInt(quote.otherAmountThreshold) < (BigInt(quote.outAmount) * BigInt(10000 - expected.slippageBps)) / 10000n
  )
    throw Error('Inconsistent USDC/SOL quote')
  return { sol: Number(quote.outAmount) / 1e9, minimumSol: Number(quote.otherAmountThreshold) / 1e9 }
}

/** SOL/USDC at a new price for the same liquidity and bounds, excluding fees, rewards and costs. */
export function previewLiquidity(budget: number, entry: number, range: PriceBand, price: number) {
  const { lower, upper } = range
  if (![budget, entry, lower, upper, price].every((n) => Number.isFinite(n) && n > 0) || lower >= upper) {
    throw new Error('Invalid liquidity preview')
  }

  // Concentrated liquidity: token A = L * (1/sqrt(P) - 1/sqrt(upper)), B = L * (sqrt(P) - sqrt(lower)).
  // Clamp token quantities to the band but always value SOL at the scenario price.
  function amounts(at: number, liquidity: number) {
    const sqrt = Math.sqrt(Math.min(upper, Math.max(lower, at)))
    const sol = liquidity * (1 / sqrt - 1 / Math.sqrt(upper))
    const usdc = liquidity * (sqrt - Math.sqrt(lower))
    return { sol, usdc, value: sol * at + usdc }
  }

  const liquidity = budget / amounts(entry, 1).value
  const initial = amounts(entry, liquidity)
  const position = amounts(price, liquidity)
  const hold = initial.sol * price + initial.usdc
  return { initial, position, hold, inRange: lower <= price && price < upper }
}
