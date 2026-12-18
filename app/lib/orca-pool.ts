import { PublicKey, type Connection } from '@solana/web3.js'
import type { Token } from './tokens'

// Orca mainnet, SOL (A) / USDC (B), fee tier index 4. The swap ranking does not select this market.
export const SOL_USDC_WHIRLPOOL = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE'
export const SOL_VAULT = 'EUuUbDcafPrmVTD5M6qoJAoyyNbihBhugADAxRMn5he9'
export const USDC_VAULT = '2WLWEuKDgkDUccTpbwYp1GToYktiSB1cXvreHUwiSUVP'
export const ORCA_PORTFOLIO_URL = 'https://www.orca.so/portfolio'
const CONFIG = '2LecshUwdy9xi7meFgHtFJQNSKk4KdTrcpvaB56dP2NQ'
export const PROGRAM = 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'
const DISCRIMINATOR = [63, 149, 209, 12, 225, 128, 99, 9]

// Whirlpool account layout, including the 8-byte discriminator:
// https://github.com/orca-so/whirlpools/blob/main/programs/whirlpool/src/state/whirlpool.rs
const OFFSET = {
  config: 8,
  spacing: 41,
  tier: 43,
  fee: 45,
  liquidity: 49,
  sqrtPrice: 65,
  tick: 81,
  mintA: 101,
  mintB: 181,
}

function u128(view: DataView, offset: number) {
  let n = 0n
  for (let i = offset + 15; i >= offset; --i) {
    n = (n << 8n) | BigInt(view.getUint8(i))
  }
  return n
}

/** One confirmed account read. Floating point is for display only, never transaction amounts. */
export async function readWhirlpool(
  connection: Pick<Connection, 'getAccountInfoAndContext'>,
  address: string,
  tokenA: Token,
  tokenB: Token,
) {
  if (address !== SOL_USDC_WHIRLPOOL) throw Error('Unsupported pool')
  const { value, context } = await connection.getAccountInfoAndContext(new PublicKey(address), 'confirmed')
  if (!value || value.executable || value.owner.toBase58() !== PROGRAM) {
    throw new Error('Orca pool not found')
  }

  const data = value.data
  const mint = (offset: number) => new PublicKey(data.subarray(offset, offset + 32)).toBase58()
  if (
    data.length !== 653 ||
    !DISCRIMINATOR.every((byte, i) => data[i] === byte) ||
    mint(OFFSET.config) !== CONFIG ||
    mint(OFFSET.mintA) !== tokenA.mint ||
    mint(OFFSET.mintB) !== tokenB.mint ||
    mint(133) !== SOL_VAULT ||
    mint(213) !== USDC_VAULT
  ) {
    throw new Error('Unexpected Orca pool layout or token pair')
  }

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const tickSpacing = view.getUint16(OFFSET.spacing, true)
  const feeRate = view.getUint16(OFFSET.fee, true)
  const tick = view.getInt32(OFFSET.tick, true)
  const sqrtPriceX64 = u128(view, OFFSET.sqrtPrice).toString()
  const rawPrice = (Number(sqrtPriceX64) / 2 ** 64) ** 2
  // At a tick boundary the active tick can be the one immediately to its left.
  const impliedTick = Math.log(rawPrice) / Math.log(1.0001)
  if (
    !Number.isSafeInteger(context.slot) ||
    context.slot <= 0 ||
    tickSpacing !== 4 ||
    view.getUint16(OFFSET.tier, true) !== 4 ||
    feeRate !== 400 ||
    Math.abs(tick) > 443636 ||
    u128(view, OFFSET.liquidity) === 0n ||
    impliedTick < tick - 1e-6 ||
    impliedTick > tick + 1.000001
  ) {
    throw new Error('No usable price for this pool')
  }
  const scale = 10 ** (tokenA.decimals - tokenB.decimals)
  return {
    price: rawPrice * scale,
    sqrtPriceX64,
    tickSpacing,
    scale,
    tick,
    feeRate,
    slot: context.slot,
    ts: Date.now(),
  }
}

// Standard (unbundled) position mints can use either SPL Token program.
export const OWNER_PROGRAMS = [
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
] as const
const POSITION = [170, 188, 143, 228, 122, 64, 247, 208]
const limit = 30
const program = new PublicKey(PROGRAM)

export function positionAddress(mint: PublicKey) {
  // ASCII "position". Uint8Array also works on mobile without a global Buffer.
  return PublicKey.findProgramAddressSync(
    [Uint8Array.of(112, 111, 115, 105, 116, 105, 111, 110), mint.toBytes()],
    program,
  )[0]
}

// Layout: https://github.com/orca-so/whirlpools/blob/main/programs/whirlpool/src/state/position.rs
export function decodePosition(
  address: PublicKey,
  value: Awaited<ReturnType<Connection['getMultipleAccountsInfo']>>[number],
) {
  if (!value || value.executable || !value.owner.equals(program)) return null
  const data = value.data
  if (
    data.length !== 216 ||
    !POSITION.every((byte, i) => data[i] === byte) ||
    new PublicKey(data.subarray(8, 40)).toBase58() !== SOL_USDC_WHIRLPOOL
  )
    return null
  const mint = new PublicKey(data.subarray(40, 72))
  if (!positionAddress(mint).equals(address)) return null
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const lower = view.getInt32(88, true)
  const upper = view.getInt32(92, true)
  if (lower < -443636 || upper > 443636 || lower >= upper || lower % 4 || upper % 4) return null
  // Uncollected fees cannot be inferred from the stored checkpoint alone.
  return { address: address.toBase58(), mint: mint.toBase58(), lower, upper, liquidity: u128(view, 72) }
}

type Position = NonNullable<ReturnType<typeof decodePosition>>
type PositionReader = Pick<Connection, 'getMultipleAccountsInfo'>
export async function readPositions(
  tokens: Pick<Connection, 'getTokenAccountsByOwner'>,
  accounts: PositionReader,
  address: string,
) {
  const owner = new PublicKey(address)
  const candidates = new Set<string>()
  const groups = await Promise.all(
    OWNER_PROGRAMS.map(async (id) => {
      const programId = new PublicKey(id)
      // web3.js forwards this RPC projection but does not list dataSlice in the option type.
      const options = { commitment: 'confirmed', dataSlice: { offset: 0, length: 109 } } as const
      const result = await tokens.getTokenAccountsByOwner(owner, { programId }, options)
      return { programId, rows: result.value }
    }),
  )
  for (const { programId, rows } of groups) {
    for (const { account } of rows) {
      const d = account.data
      if (account.executable || !account.owner.equals(programId) || d.length < 109 || ![1, 2].includes(d[108])) continue
      if (
        !new PublicKey(d.subarray(32, 64)).equals(owner) ||
        new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(64, true) !== 1n
      )
        continue
      candidates.add(new PublicKey(d.subarray(0, 32)).toBase58())
    }
  }
  const all = [...candidates]
  const keys = all.slice(0, limit).map((mint) => positionAddress(new PublicKey(mint)))
  const positions: Position[] = []
  for (let start = 0; start < keys.length; start += 10) {
    const batch = keys.slice(start, start + 10)
    const values = await accounts.getMultipleAccountsInfo(batch, 'confirmed')
    if (values.length !== batch.length) throw Error('Incomplete position read')
    values.forEach((value, i) => {
      const position = decodePosition(batch[i], value)
      if (position && position.mint === all[start + i]) positions.push(position)
    })
  }
  return { positions, partial: all.length > limit }
}

// Estimates use the Whirlpool's raw price before applying the SOL/USDC decimal scale.
// This is only a mark to market. Never use these floats as transaction limits.
export function positionEstimate(position: Position, market: { tick: number; price: number; scale: number }) {
  const min = 1.0001 ** (position.lower / 2)
  const max = 1.0001 ** (position.upper / 2)
  const current = Math.min(max, Math.max(min, Math.sqrt(market.price / market.scale)))
  const liquidity = Number(position.liquidity)
  const sol = (liquidity * (1 / current - 1 / max)) / 1e9
  const usdc = (liquidity * (current - min)) / 1e6
  return {
    sol,
    usdc,
    value: sol * market.price + usdc,
    lower: min * min * market.scale,
    upper: max * max * market.scale,
    inRange: market.tick >= position.lower && market.tick < position.upper,
  }
}

// Web RPCs can reject getTokenAccountsByOwner. Jupiter is only a candidate list.
// Always verify the token holder and the program-derived position together at confirmed commitment.
type Candidate = { mint: PublicKey; tokenAccount: PublicKey }
const associatedTokenProgram = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
async function positionCandidates(owner: PublicKey, signal?: AbortSignal) {
  const abort = new AbortController()
  const cancel = () => abort.abort()
  if (signal?.aborted) cancel()
  signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, 10000)
  try {
    const response = await fetch('https://api.jup.ag/ultra/v1/holdings/' + owner.toBase58(), {
      signal: abort.signal,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
    if (!response.ok) throw Error('Position discovery unavailable')
    const { tokens } = await response.json()
    if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) throw Error('Invalid token index')
    const candidates: Candidate[] = []
    for (const [mint, items] of Object.entries(tokens)) {
      if (!Array.isArray(items)) throw Error('Invalid token list')
      for (const entry of items) {
        if (typeof entry?.amount !== 'string' || !Number.isInteger(entry.decimals)) throw Error('Invalid token record')
        if (entry.amount !== '1' || entry.decimals !== 0) continue
        if (typeof entry.account !== 'string') throw Error('Missing token address')
        candidates.push({ mint: new PublicKey(mint), tokenAccount: new PublicKey(entry.account) })
        if (candidates.length > limit) return candidates
      }
    }
    return candidates
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

async function byPositionKey(reader: PositionReader, owner: PublicKey, key: string) {
  // Orca may display the position PDA or the NFT mint. Verify either, never guess ownership.
  const address = new PublicKey(key)
  const [raw] = await reader.getMultipleAccountsInfo([address], 'confirmed')
  const position = decodePosition(address, raw)
  const mint = position ? new PublicKey(position.mint) : address
  return OWNER_PROGRAMS.map((programId) => {
    const tokenAccount = PublicKey.findProgramAddressSync(
      [owner.toBytes(), new PublicKey(programId).toBytes(), mint.toBytes()],
      associatedTokenProgram,
    )[0]
    return { mint, tokenAccount }
  })
}

export async function verifiedPositions(
  reader: PositionReader,
  address: string,
  positionKey?: string,
  signal?: AbortSignal,
) {
  const owner = new PublicKey(address)
  const candidates = positionKey
    ? await byPositionKey(reader, owner, positionKey)
    : await positionCandidates(owner, signal)
  const positions = new Map<string, Position>()
  const selected = candidates.slice(0, limit)
  for (let start = 0; start < selected.length; start += 5) {
    const batch = selected.slice(start, start + 5)
    const keys = batch.flatMap(({ mint, tokenAccount }) => [positionAddress(mint), tokenAccount])
    const rows = await reader.getMultipleAccountsInfo(keys, 'confirmed')
    if (rows.length !== keys.length) throw Error('Incomplete position read')
    batch.forEach(({ mint }, i) => {
      const position = decodePosition(keys[2 * i], rows[2 * i])
      const token = rows[2 * i + 1]
      if (
        !position ||
        position.mint !== mint.toBase58() ||
        !token ||
        token.executable ||
        !OWNER_PROGRAMS.some((id) => id === token.owner.toBase58())
      )
        return
      const d = token.data
      if (
        d.length < 165 ||
        ![1, 2].includes(d[108]) ||
        !new PublicKey(d.subarray(0, 32)).equals(mint) ||
        !new PublicKey(d.subarray(32, 64)).equals(owner) ||
        new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(64, true) !== 1n
      )
        return
      positions.set(position.address, position)
    })
  }
  return { positions: [...positions.values()], partial: candidates.length > limit }
}
