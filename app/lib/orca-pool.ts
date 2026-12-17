import { PublicKey, type Connection } from '@solana/web3.js'
import type { Token } from './tokens'

// Orca mainnet, SOL (A) / USDC (B), fee tier index 4. The swap ranking does not select this market.
export const SOL_USDC_WHIRLPOOL = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE'
const PROGRAM = 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'
const DISCRIMINATOR = [63, 149, 209, 12, 225, 128, 99, 9]

// Whirlpool account layout, including the 8-byte discriminator:
// https://github.com/orca-so/whirlpools/blob/main/programs/whirlpool/src/state/whirlpool.rs
const OFFSET = { spacing: 41, liquidity: 49, sqrtPrice: 65, tick: 81, mintA: 101, mintB: 181 }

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
  const { value, context } = await connection.getAccountInfoAndContext(new PublicKey(address), 'confirmed')
  if (!value || value.executable || value.owner.toBase58() !== PROGRAM) {
    throw new Error('Orca pool not found')
  }

  const data = value.data
  const mint = (offset: number) => new PublicKey(data.subarray(offset, offset + 32)).toBase58()
  if (
    data.length !== 653 ||
    !DISCRIMINATOR.every((byte, i) => data[i] === byte) ||
    mint(OFFSET.mintA) !== tokenA.mint ||
    mint(OFFSET.mintB) !== tokenB.mint
  ) {
    throw new Error('Unexpected Orca pool layout or token pair')
  }

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const tickSpacing = view.getUint16(OFFSET.spacing, true)
  const tick = view.getInt32(OFFSET.tick, true)
  const rawPrice = (Number(u128(view, OFFSET.sqrtPrice)) / 2 ** 64) ** 2
  // At a tick boundary the active tick can be the one immediately to its left.
  const impliedTick = Math.log(rawPrice) / Math.log(1.0001)
  if (
    !tickSpacing ||
    Math.abs(tick) > 443636 ||
    u128(view, OFFSET.liquidity) === 0n ||
    impliedTick < tick - 1e-6 ||
    impliedTick > tick + 1.000001
  ) {
    throw new Error('No usable price for this pool')
  }
  const scale = 10 ** (tokenA.decimals - tokenB.decimals)
  return { price: rawPrice * scale, tickSpacing, scale, slot: context.slot }
}
