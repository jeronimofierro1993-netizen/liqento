import type { DepositPlan } from './liquidity.ts'

// Pass only an editable budget and tick range to LIQENTO Android.
// Never include a signer, a transaction, a wallet address, authorizations or a callback.
export function planLink(plan: DepositPlan) {
  return (
    'liqento://liquidity?units=' + plan.budgetUnits + '&lo=' + plan.bounds.tickLower + '&hi=' + plan.bounds.tickUpper
  )
}
export function incomingPlan(query: Record<string, unknown>) {
  const { units, lo, hi } = query
  if (
    Object.keys(query).some((k) => !['units', 'lo', 'hi'].includes(k)) ||
    typeof units !== 'string' ||
    !/^[1-9]\d{6,14}$/.test(units) ||
    typeof lo !== 'string' ||
    typeof hi !== 'string' ||
    !/^-?\d{1,6}$/.test(lo) ||
    !/^-?\d{1,6}$/.test(hi)
  )
    return null
  const lower = Number(lo),
    upper = Number(hi)
  if (lower >= upper || lower % 4 || upper % 4 || lower < -443636 || upper > 443636) return null
  return { amount: String(Number(units) / 1e6), lower, upper }
}
