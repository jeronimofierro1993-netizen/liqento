import { readBatches } from './rules'
import { Connection, PublicKey } from '@solana/web3.js'
import { AppConfig } from '../constants/app-config'
import { readWhirlpool, SOL_USDC_WHIRLPOOL } from '../lib/orca-pool'
import { SOL, USDC, USDT } from '../lib/tokens'

export type Asset = {
  id: string
  name: string
  symbol: string
  image: string
  price: number
  change: number | null
  ts: number
  trend: number[]
  mint?: string
  decimals?: number
}
type Row = {
  id: string
  current_price: number
  price_change_percentage_24h: number | null
  last_updated: string
  sparkline_in_7d?: { price: number[] }
}
export type Point = [number, number]
export const isStock = (item: Asset) => item.id.endsWith('-xstock')
const nativeTokens = [SOL, USDC, USDT]
// The catalog fixes tradable mints locally. A market response can update prices, never swap destinations.
export const catalog = (require('../public/markets.json') as Asset[]).map((a) => ({
  ...a,
  ...nativeTokens.find((t) => t.symbol === a.symbol),
}))
export const sol = catalog.find((a) => a.symbol === 'SOL')!
export const usdc = catalog.find((a) => a.symbol === 'USDC')!
export const format = (v: number, max = 2, min = 0) =>
  v.toLocaleString('es-AR', { maximumFractionDigits: max, minimumFractionDigits: min })
export const digits = (v: number) => (v < 0.001 ? 8 : v < 2 ? 4 : 2)
export const money = (v: number) => 'US$ ' + format(v, digits(v), 2)
export const percent = (v: number) => (v > 0 ? '+' : '') + format(v, 2, 2) + '%'
export const time = (ts: number) =>
  new Date(ts).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const date = (ts: number) => new Date(ts).toLocaleDateString('es-AR', { day: '2-digit', month: 'short' })
export const short = (s: string) => s.slice(0, 5) + '…' + s.slice(-4)
export const recent = (ts: number) => Date.now() - ts < 10 * 60_000 && ts < Date.now() + 60_000

async function json<T>(url: string): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8500)
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!response.ok) throw Error('Servicio no disponible')
    return (await response.json()) as T
  } finally {
    clearTimeout(timer)
  }
}
const gecko = 'https://api.coingecko.com/api/v3/coins'
export async function markets(): Promise<Asset[]> {
  const ids = catalog.map((a) => a.id).join(',')
  const rows = AppConfig.apiUrl
    ? (await json<{ coins: Row[] }>(AppConfig.apiUrl + '/markets?ids=' + ids)).coins
    : await json<Row[]>(gecko + '/markets?vs_currency=usd&sparkline=true&ids=' + ids)
  if (!Array.isArray(rows) || !rows.length) throw Error('No hay precios')
  return catalog.map((a) => {
    const row = rows.find((r) => r.id === a.id)
    const ts = Date.parse(row?.last_updated ?? '')
    if (!row || !Number.isFinite(row.current_price) || row.current_price <= 0 || !Number.isFinite(ts) || ts <= a.ts)
      return a
    const trend = row.sparkline_in_7d?.price?.filter((n) => n > 0 && Number.isFinite(n))
    return {
      ...a,
      ts,
      price: row.current_price,
      change: row.price_change_percentage_24h,
      trend: trend?.length ? trend : [],
    }
  })
}

export async function historyFor(id: string, days: number) {
  const url = AppConfig.apiUrl
    ? AppConfig.apiUrl + '/markets/' + id + '/chart?days=' + days
    : gecko + '/' + id + '/market_chart?vs_currency=usd&days=' + days
  const { prices } = await json<{ prices: Point[] }>(url)
  const valid = prices.filter(([t, n]) => Number.isFinite(t) && Number.isFinite(n) && n > 0)
  if (valid.length < 2) throw Error('Sin historial')
  return valid
}

export function referenceHistory(asset: Asset, days: number): Point[] {
  if (asset.id === 'solana' && days === 1) return require('../public/sol-1.json')
  if (asset.id === 'solana' && days === 30) return require('../public/sol-30.json')
  if (days > 7 || asset.trend.length < 2) return []
  const values = asset.trend.slice(-24 * days)
  return values.map((n, i) => [asset.ts - (values.length - i) * 3600000, n])
}

export const connection = new Connection(process.env.EXPO_PUBLIC_RPC_URL || 'https://solana-rpc.publicnode.com', {
  commitment: 'confirmed',
  disableRetryOnRateLimit: true,
  fetch: (input, init) => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)
    return fetch(input, { ...init, signal: controller.signal, referrerPolicy: 'no-referrer' }).finally(() =>
      clearTimeout(timeout),
    )
  },
})
export async function whirlpool() {
  const market = await readWhirlpool(connection, SOL_USDC_WHIRLPOOL, SOL, USDC)
  return { ...market, ts: Date.now() }
}

const associated = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
const spl = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
const token2022 = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')

export function publicAddress(value: string) {
  try {
    const address = new PublicKey(value.trim()).toBase58()
    return address === value.trim() ? address : null
  } catch {
    return null
  }
}

// Only standard associated accounts for the displayed catalog, plus native SOL. No full-wallet claim.
export async function balances(address: string) {
  const owner = new PublicKey(address)
  const tracked = catalog
    .filter((a) => a.mint && a.mint !== SOL.mint)
    .map((a) => {
      const program = isStock(a) ? token2022 : spl
      const mint = new PublicKey(a.mint!)
      const [ata] = PublicKey.findProgramAddressSync(
        [owner.toBuffer(), program.toBuffer(), mint.toBuffer()],
        associated,
      )
      return { a, ata, mint, program }
    })
  // PublicNode accepts at most ten accounts per call. Fail the whole estimate if a batch fails.
  const keys = [owner, ...tracked.map((t) => t.ata)]
  const [wallet, ...accounts] = await readBatches(keys, (batch) => connection.getMultipleAccountsInfo(batch))
  const amounts: Record<string, number> = { SOL: (wallet?.lamports ?? 0) / 1e9 }
  accounts.forEach((info, i) => {
    if (!info) return
    const { a, mint, program } = tracked[i]
    const bytes = info.data
    if (
      !info.owner.equals(program) ||
      bytes.length < 165 ||
      !new PublicKey(bytes.subarray(0, 32)).equals(mint) ||
      !new PublicKey(bytes.subarray(32, 64)).equals(owner)
    )
      throw Error('Cuenta inesperada')
    const raw = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(64, true)
    amounts[a.symbol] = Number(raw) / 10 ** a.decimals!
  })
  return amounts
}
