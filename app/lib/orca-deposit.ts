import { Buffer } from 'buffer'
import {
  ComputeBudgetProgram,
  Keypair,
  PACKET_DATA_SIZE,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  type Connection,
} from '@solana/web3.js'
import {
  OWNER_PROGRAMS,
  PROGRAM,
  SOL_USDC_WHIRLPOOL,
  SOL_VAULT,
  USDC_VAULT,
  positionAddress,
  decodePosition,
  readWhirlpool,
} from './orca-pool.ts'
import { SOL, USDC } from './tokens.ts'
import { planCurrent, type DepositPlan } from './liquidity.ts'

const mainnet = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
const whirlpool = new PublicKey(SOL_USDC_WHIRLPOOL)
const orca = new PublicKey(PROGRAM)
const sol = new PublicKey(SOL.mint)
const usdc = new PublicKey(USDC.mint)
const [token, token2022] = OWNER_PROGRAMS.map((s) => new PublicKey(s))
const associated = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
const memo = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
const metadataAuth = new PublicKey('3axbTs2z5GBy6usVbNVoqEgZMng3vZvMnAoX29BFfwhr')
const vaultA = new PublicKey(SOL_VAULT)
const vaultB = new PublicKey(USDC_VAULT)
const system = SystemProgram.programId
const q128 = 1n << 128n
type CheckError =
  'expired' | 'network' | 'range' | 'wallet' | 'funds' | 'sol' | 'arrays' | 'simulation' | 'integrity' | 'size'
export class DepositError extends Error {
  code: CheckError
  constructor(code: CheckError) {
    super(code)
    this.code = code
  }
}
function ensure(ok: unknown, code: CheckError): asserts ok {
  if (!ok) throw new DepositError(code)
}

// Tick spacing 4 makes the square-root exponent integral. Compute with fixed-point
// precision, leaving a guard inside each tick boundary for the program's own rounding.
function sqrtAtTick(tick: number) {
  ensure(Number.isInteger(tick) && tick % 4 === 0 && Math.abs(tick) <= 443636, 'range')
  let n = Math.abs(tick) / 2
  let factor = tick < 0 ? (10000n * q128) / 10001n : (10001n * q128) / 10000n
  let value = q128
  while (n) {
    if (n % 2) value = (value * factor) >> 128n
    factor = (factor * factor) >> 128n
    n = Math.floor(n / 2)
  }
  return value >> 64n
}
export function depositCaps(plan: DepositPlan) {
  const {
    market,
    bounds: { tickLower, tickUpper },
  } = plan
  ensure(
    market.scale === 1000 && market.feeRate === 400 && market.tickSpacing === 4 && /^\d+$/.test(market.sqrtPriceX64),
    'integrity',
  )
  const total = BigInt(plan.budgetUnits)
  ensure(total >= 1_000_000n && total < 1_000_000_000_000_000n && Number(total) / 1e6 === plan.budget, 'integrity')
  const p = BigInt(market.sqrtPriceX64)
  const l = sqrtAtTick(tickLower)
  const h = sqrtAtTick(tickUpper)
  ensure(l < p && p < h && market.tick >= tickLower && market.tick < tickUpper, 'range')
  // Price budget for A vs B at the current sqrt price. Include the fixed swap fee.
  const a = p * (h - p) * 1_000_000n
  const b = h * (p - l) * BigInt(1_000_000 - market.feeRate)
  const swap = (total * a + (a + b) / 2n) / (a + b)
  const maxB = total - swap
  // 50 bps below spot includes the pool fee, rounding, price movement and impact.
  const minSol = (swap * q128 * 9950n) / (p * p * 10000n)
  // Keep the deposit strictly inside its range and within ~0.49% of the quoted price.
  const floor = (p * 9976n) / 10000n
  const ceil = (p * 10024n) / 10000n
  const minPrice = floor > l + 1024n ? floor : l + 1024n
  const maxPrice = ceil < h - 1024n ? ceil : h - 1024n
  ensure(swap > 0n && maxB > 0n && minSol > 0n && minSol < 1n << 64n && minPrice < p && p < maxPrice, 'range')
  return { total, swap, maxB, minSol, minPrice, maxPrice }
}

function pda(...seeds: (Uint8Array | Buffer)[]) {
  return PublicKey.findProgramAddressSync(seeds, orca)[0]
}
export function tokenAccount(owner: PublicKey, mint: PublicKey, program = token) {
  return PublicKey.findProgramAddressSync([owner.toBytes(), program.toBytes(), mint.toBytes()], associated)[0]
}
function arrayAt(tick: number) {
  const start = Math.floor(tick / (4 * 88)) * (4 * 88)
  return pda(Buffer.from('tick_array'), whirlpool.toBytes(), Buffer.from(String(start)))
}
export function depositAccounts(owner: PublicKey, plan: DepositPlan) {
  const { tickLower, tickUpper } = plan.bounds
  const start = plan.market.tick + 4 // B to A traversal begins at the next initializable tick
  return {
    owner,
    solAccount: tokenAccount(owner, sol),
    usdcAccount: tokenAccount(owner, usdc),
    lower: arrayAt(tickLower),
    upper: arrayAt(tickUpper),
    swapTicks: [0, 352, 704].map((offset) => arrayAt(start + offset)),
    oracle: pda(Buffer.from('oracle'), whirlpool.toBytes()),
  }
}
const meta = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner })
const write = (pubkey: PublicKey) => meta(pubkey, true)
const signer = (pubkey: PublicKey) => meta(pubkey, true, true)
function bytes(n: bigint, length: number) {
  ensure(n >= 0n && n < 1n << BigInt(8 * length), 'integrity')
  return Array.from({ length }, (_, i) => Number((n >> BigInt(8 * i)) & 255n))
}
const signedTick = (tick: number) => bytes(BigInt.asUintN(32, BigInt(tick)), 4)
function instruction(programId: PublicKey, keys: ReturnType<typeof meta>[], data: number[]) {
  return new TransactionInstruction({ programId, keys, data: Buffer.from(data) })
}

// Fixed layouts from the Orca Whirlpool IDL (whirlpools-sdk 0.22.0).
// No instruction, executable address or transaction bytes are accepted from a quote API.
export function depositTransaction(
  plan: DepositPlan,
  owner: PublicKey,
  mint: PublicKey,
  blockhash: string,
  createSolAccount: boolean,
) {
  const { swap, maxB, minSol, minPrice, maxPrice } = depositCaps(plan)
  const { solAccount, usdcAccount, lower, upper, swapTicks, oracle } = depositAccounts(owner, plan)
  const position = positionAddress(mint)
  const nft = tokenAccount(owner, mint, token2022)
  const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: 600000 })]
  if (createSolAccount) {
    // Non-idempotent creation. If someone created it in the meantime, the transaction must fail.
    ixs.push(
      instruction(
        associated,
        [signer(owner), write(solAccount), meta(owner), meta(sol), meta(system), meta(token)],
        [],
      ),
    )
  }
  ixs.push(
    instruction(
      orca,
      [
        meta(token),
        meta(owner, false, true),
        write(whirlpool),
        write(solAccount),
        write(vaultA),
        write(usdcAccount),
        write(vaultB),
        ...swapTicks.map(write),
        write(oracle),
      ],
      [248, 198, 158, 145, 225, 117, 135, 200, ...bytes(swap, 8), ...bytes(minSol, 8), ...bytes(maxPrice, 16), 1, 0],
    ),
    instruction(
      orca,
      [
        signer(owner),
        meta(owner),
        write(position),
        signer(mint),
        write(nft),
        meta(whirlpool),
        meta(token2022),
        meta(system),
        meta(associated),
        meta(metadataAuth),
      ],
      [
        212,
        47,
        95,
        92,
        114,
        102,
        131,
        250,
        ...signedTick(plan.bounds.tickLower),
        ...signedTick(plan.bounds.tickUpper),
        1,
      ],
    ),
    // No more WSOL than the minimum received can be deposited. Existing WSOL is never consumed.
    instruction(
      orca,
      [
        write(whirlpool),
        meta(token),
        meta(token),
        meta(memo),
        meta(owner, false, true),
        write(position),
        meta(nft),
        meta(sol),
        meta(usdc),
        write(solAccount),
        write(usdcAccount),
        write(vaultA),
        write(vaultB),
        write(lower),
        write(upper),
      ],
      [
        239,
        251,
        9,
        124,
        210,
        198,
        53,
        43,
        0,
        ...bytes(minSol, 8),
        ...bytes(maxB, 8),
        ...bytes(minPrice, 16),
        ...bytes(maxPrice, 16),
        0,
      ],
    ),
  )
  if (createSolAccount) ixs.push(instruction(token, [write(solAccount), write(owner), meta(owner, false, true)], [9]))
  const message = new TransactionMessage({
    payerKey: owner,
    recentBlockhash: blockhash,
    instructions: ixs,
  }).compileToV0Message()
  const transaction = new VersionedTransaction(message)
  ensure(transaction.serialize().length <= PACKET_DATA_SIZE, 'size')
  return { transaction, position, nft, ixs }
}

export type SimulationReader = Pick<
  Connection,
  | 'getGenesisHash'
  | 'getMultipleAccountsInfoAndContext'
  | 'getLatestBlockhashAndContext'
  | 'getFeeForMessage'
  | 'simulateTransaction'
>
type RawAccount = Awaited<ReturnType<Connection['getMultipleAccountsInfo']>>[number]
function amount(account: RawAccount, mint: PublicKey, owner: PublicKey, program = token) {
  ensure(account && !account.executable && account.owner.equals(program), 'wallet')
  const data = account.data
  ensure(
    data.length >= 165 &&
      data[108] === 1 &&
      new PublicKey(data.subarray(0, 32)).equals(mint) &&
      new PublicKey(data.subarray(32, 64)).equals(owner),
    'wallet',
  )
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(64, true)
}
function accountData(a: { data: string[]; owner: string; lamports: number; executable: boolean } | null): RawAccount {
  if (!a) return null
  ensure(a.data[1] === 'base64' && Number.isSafeInteger(a.lamports) && a.lamports >= 0, 'integrity')
  return {
    data: Buffer.from(a.data[0], 'base64'),
    lamports: a.lamports,
    owner: new PublicKey(a.owner),
    executable: a.executable,
  }
}

export async function simulateDeposit(rpc: SimulationReader, plan: DepositPlan, owner: PublicKey) {
  ensure(planCurrent(plan, plan.market), 'expired')
  ensure(PublicKey.isOnCurve(owner.toBytes()), 'wallet')
  const caps = depositCaps(plan)
  const { solAccount, usdcAccount, lower, upper } = depositAccounts(owner, plan)
  const [chain, before] = await Promise.all([
    rpc.getGenesisHash(),
    rpc.getMultipleAccountsInfoAndContext([owner, usdcAccount, solAccount, lower, upper, whirlpool], {
      commitment: 'confirmed',
      minContextSlot: plan.market.slot,
    }),
  ])
  ensure(chain === mainnet, 'network')
  const [payer, dollars, wrapped, lo, hi, pool] = before.value
  const current = await readWhirlpool(
    { getAccountInfoAndContext: async () => ({ value: pool, context: before.context }) },
    SOL_USDC_WHIRLPOOL,
    SOL,
    USDC,
  )
  ensure(
    planCurrent(plan, current) &&
      BigInt(current.sqrtPriceX64) > caps.minPrice &&
      BigInt(current.sqrtPriceX64) < caps.maxPrice,
    'expired',
  )
  ensure(payer && !payer.executable && payer.owner.equals(system) && payer.data.length === 0, 'wallet')
  ensure(dollars && amount(dollars, usdc, owner) >= caps.total, 'funds')
  const previous = amount(dollars, usdc, owner)
  const previousSol = wrapped ? amount(wrapped, sol, owner) : 0n
  ensure(lo && hi && lo.owner.equals(orca) && hi.owner.equals(orca), 'arrays')
  const { value: life, context } = await rpc.getLatestBlockhashAndContext({
    commitment: 'confirmed',
    minContextSlot: before.context.slot,
  })
  // This new key only authorizes creation of the position mint. The user's wallet is always the owner.
  const mint = Keypair.generate()
  const { transaction, position, nft } = depositTransaction(plan, owner, mint.publicKey, life.blockhash, !wrapped)
  const addresses = [position, mint.publicKey, nft, usdcAccount, solAccount, lower, upper, owner].map((k) =>
    k.toBase58(),
  )
  const [sim, fee] = await Promise.all([
    rpc.simulateTransaction(transaction, {
      commitment: 'confirmed',
      sigVerify: false,
      replaceRecentBlockhash: false,
      minContextSlot: context.slot,
      accounts: { encoding: 'base64', addresses },
    }),
    rpc.getFeeForMessage(transaction.message, 'confirmed'),
  ])
  ensure(!sim.value.err && sim.value.accounts?.length === addresses.length, 'simulation')
  ensure(fee.value != null && Number.isSafeInteger(fee.value) && fee.value > 0 && fee.value <= 100000, 'integrity')
  const [positionData, mintInfo, nftInfo, postDollars, postSol, postLo, postHi, postOwner] =
    sim.value.accounts.map(accountData)
  const lp = decodePosition(position, positionData)
  ensure(
    lp &&
      lp.mint === mint.publicKey.toBase58() &&
      lp.lower === plan.bounds.tickLower &&
      lp.upper === plan.bounds.tickUpper &&
      lp.liquidity > 0n,
    'integrity',
  )
  ensure(
    positionData &&
      mintInfo &&
      mintInfo.owner.equals(token2022) &&
      nftInfo &&
      amount(nftInfo, mint.publicKey, owner, token2022) === 1n,
    'integrity',
  )
  ensure(wrapped ? amount(postSol, sol, owner) >= previousSol : !postSol, 'integrity')
  const spent = previous - amount(postDollars, usdc, owner)
  ensure(
    spent > 0n && spent <= caps.total && postLo && postHi && postOwner && postOwner.owner.equals(system),
    'integrity',
  )
  const accountRent =
    positionData.lamports +
    mintInfo.lamports +
    nftInfo.lamports +
    Math.max(0, postLo.lamports - lo.lamports) +
    (lower.equals(upper) ? 0 : Math.max(0, postHi.lamports - hi.lamports))
  ensure(
    accountRent > 0 && accountRent <= 50_000_000 && payer.lamports - postOwner.lamports <= accountRent + fee.value,
    'sol',
  )
  ensure(planCurrent(plan, current) && sim.context.slot >= context.slot, 'expired')
  return {
    plan,
    owner: owner.toBase58(),
    mint,
    position: lp,
    message: Uint8Array.from(transaction.message.serialize()),
    life,
    slot: sim.context.slot,
    spent: spent.toString(),
    feeLamports: fee.value,
    accountRent,
    createdAt: Date.now(),
    unwrap: !wrapped,
  }
}

export type CheckedDeposit = Awaited<ReturnType<typeof simulateDeposit>>
