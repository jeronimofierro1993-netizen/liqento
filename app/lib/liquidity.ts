// Reference calculations only. A real deposit also needs an executable quote, token rounding and slippage limits.
type Range = { lower: number; upper: number }
type Market = { price: number; scale: number; tickSpacing: number }

export function previewBudget(text: string) {
  const value = text.trim().replace(',', '.')
  if (!/^\d{1,9}(\.\d{0,6})?$/.test(value) || Number(value) < 1) return null
  return Number(value)
}

/** Round the illustrative -20%/+25% band outwards to usable ticks, in base units. */
export function pilotRange({ price, scale, tickSpacing }: Market) {
  const tick = (p: number) => Math.log(p / scale) / Math.log(1.0001) / tickSpacing
  const lowerTick = Math.floor(tick(price * 0.8)) * tickSpacing
  const upperTick = Math.ceil(tick(price * 1.25)) * tickSpacing
  return { lower: scale * 1.0001 ** lowerTick, upper: scale * 1.0001 ** upperTick }
}

/** SOL/USDC at a new price for the same liquidity and bounds, excluding fees, rewards and costs. */
export function previewLiquidity(budget: number, entry: number, range: Range, price: number) {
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
