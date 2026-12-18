import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PublicKey } from '@solana/web3.js'
import {
  pilotRange,
  previewBudget,
  previewLiquidity,
  alignedRange,
  selectedRange,
  planDeposit,
  planCurrent,
  POOL_MAX_AGE_MS,
  referenceOutput,
} from '../lib/liquidity.ts'
import {
  readWhirlpool,
  SOL_USDC_WHIRLPOOL,
  ORCA_POOL_URL,
  positionAddress,
  decodePosition,
  readPositions,
  verifiedPositions,
  positionEstimate,
  OWNER_PROGRAMS,
} from '../lib/orca-pool.ts'
import { SOL, USDC } from '../lib/tokens.ts'

// Public mainnet Whirlpool account. No RPC or wallet needed for these tests.
const fixture = JSON.parse(readFileSync(new URL('./fixtures/sol-usdc.json', import.meta.url), 'utf8'))
const account = () => ({
  owner: new PublicKey(fixture.owner),
  executable: false,
  data: Buffer.from(fixture.data, 'base64'),
})
function read(value) {
  const connection = {
    async getAccountInfoAndContext(key, commitment) {
      assert.equal(key.toBase58(), SOL_USDC_WHIRLPOOL)
      assert.equal(commitment, 'confirmed')
      return { value, context: { slot: fixture.slot } }
    },
  }
  return readWhirlpool(connection, SOL_USDC_WHIRLPOOL, SOL, USDC)
}
function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≉ ${expected}`)
}

test('the pilot address derives from the Orca mainnet config, token order and fee tier', () => {
  const [address] = PublicKey.findProgramAddressSync(
    [
      Buffer.from('whirlpool'),
      new PublicKey('2LecshUwdy9xi7meFgHtFJQNSKk4KdTrcpvaB56dP2NQ').toBuffer(),
      new PublicKey(SOL.mint).toBuffer(),
      new PublicKey(USDC.mint).toBuffer(),
      Buffer.from([4, 0]),
    ],
    new PublicKey(fixture.owner),
  )
  assert.equal(address.toBase58(), SOL_USDC_WHIRLPOOL)
})

test('decodes the reference price, rounds outwards and matches Orca amounts', async () => {
  const market = await read(account())
  assert.equal(market.slot, fixture.slot)
  assert.equal(market.tickSpacing, 4)
  assert.equal(market.scale, 1000)
  near(market.price, 57.92936267579564)
  const range = pilotRange(market)
  // @orca-so/whirlpools-core 3.1.1, ticks -30720 and -26252, liquidity 10^12.
  // The next tick above 1.25 * price is needed even when the floored tick is initializable.
  near(range.lower, 46.335521443320516)
  near(range.upper, 72.43477706268968)
  const budget = 439.226344061 * market.price + 25428.320973
  for (const [factor, sol, usdc] of [
    [0.7, 930.033947539, 0],
    [0.9, 663.970344554, 13077.150602],
    [1, 439.226344061, 25428.320973],
    [1.1, 245.872486456, 37175.88807],
    [1.4, 0, 53880.223989],
  ]) {
    const { position } = previewLiquidity(budget, market.price, range, market.price * factor)
    near(position.sol, sol)
    near(position.usdc, usdc, 0.000001)
  }
})

test('rejects missing, executable, foreign, truncated or mismatched accounts', async () => {
  for (const value of [null, { ...account(), executable: true }, { ...account(), owner: new PublicKey(SOL.mint) }]) {
    await assert.rejects(read(value), /pool not found/)
  }
  await assert.rejects(read({ ...account(), data: account().data.subarray(1) }), /layout or token pair/)
  for (const offset of [0, 8, 101, 181]) {
    const value = account()
    value.data[offset] ^= 1
    await assert.rejects(read(value), /layout or token pair/)
  }
})

test('rejects missing spacing, empty liquidity, zero price and inconsistent tick', async () => {
  for (const [offset, length] of [
    [41, 2],
    [43, 2],
    [45, 2],
    [49, 16],
    [65, 16],
    [81, 4],
  ]) {
    const value = account()
    value.data.fill(0, offset, offset + length)
    await assert.rejects(read(value), /No usable price/)
  }
})

const range = { lower: 80, upper: 125 }
const scenario = (price) => previewLiquidity(10000, 100, range, price)

test('a 10,000 USDC preview starts at 50 SOL plus 5,000 USDC and holds that basket as the benchmark', () => {
  const { initial, position, hold, inRange } = scenario(100)
  near(initial.sol, 50)
  near(initial.usdc, 5000)
  near(position.value, 10000)
  near(hold, 10000)
  assert.equal(inRange, true)
  near(scenario(90).hold, 9500)
  assert.ok(scenario(90).position.value < scenario(90).hold)
})

test('at and below the floor, SOL units stop changing but value can keep falling', () => {
  const floor = scenario(80)
  const lower = scenario(60)
  assert.equal(floor.inRange, true)
  assert.equal(lower.inRange, false)
  near(floor.position.sol, 105.90169943749)
  assert.equal(lower.position.sol, floor.position.sol)
  assert.equal(lower.position.usdc, 0)
  near(lower.position.value, 60 * floor.position.sol)
  assert.ok(lower.position.value < floor.position.value)
})

test('at and above the ceiling the position is entirely USDC', () => {
  const cap = scenario(125)
  assert.equal(cap.inRange, false)
  assert.equal(cap.position.sol, 0)
  near(cap.position.usdc, 10590.169943749)
  assert.deepEqual(scenario(150).position, cap.position)
})

test('the preview accepts decimal input and rejects ambiguous or unusable amounts', () => {
  assert.equal(previewBudget(' 100,12 '), 100.12)
  assert.equal(previewBudget('1.000001'), 1.000001)
  for (const bad of ['', '0', '0.4', '1e8', '-1', 'NaN', '1,2.3', '1.0000001', '1000000000']) {
    assert.equal(previewBudget(bad), null)
  }
  for (const bad of [0, NaN, Infinity, -1]) assert.throws(() => scenario(bad), /Invalid/)
  assert.throws(() => previewLiquidity(100, 100, { lower: 80, upper: 80 }, 100), /Invalid/)
})

test('a plan conserves the USDC budget at base-unit precision, aligns the ticks and pins the URL', async () => {
  const market = await read(account())
  assert.equal(ORCA_POOL_URL, 'https://www.orca.so/pools/' + SOL_USDC_WHIRLPOOL)
  for (const choice of ['standard', 'narrow', 'custom']) {
    const desired = selectedRange(market.price, choice, '49,7', '80.234')
    const plan = planDeposit(market, '1000,123456', desired)
    assert.ok(planCurrent(plan, market))
    assert.equal((plan.bounds.tickLower % 4) + 0, 0)
    assert.equal((plan.bounds.tickUpper % 4) + 0, 0)
    assert.ok(plan.bounds.lower <= desired.lower && plan.bounds.upper >= desired.upper)
    assert.equal(BigInt(plan.swapUnits) + BigInt(Math.round(plan.keepUsdc * 1e6)), 1000123456n)
    near(plan.swapUsdc, plan.targetSol * market.price, 0.000001)
    assert.ok(plan.keepUsdc > 0 && plan.swapUsdc > 0)
  }
})

test('stale, future, unsupported and unaffordable plans are never actionable', async () => {
  const market = await read(account())
  const p = planDeposit(market, '10', { lower: 45, upper: 75 }, market.ts)
  for (const patch of [
    { feeRate: 399 },
    { scale: 1 },
    { tickSpacing: 8 },
    { slot: 0 },
    { ts: market.ts + 1 },
    { ts: market.ts - POOL_MAX_AGE_MS },
  ]) {
    assert.equal(planDeposit({ ...market, ...patch }, '10', p.bounds, market.ts), null)
  }
  for (const amount of ['-1', '0', '0,99', '100.0000001', '1e8'])
    assert.equal(planDeposit(market, amount, p.bounds), null)
  for (const pair of [
    ['58', '60'],
    ['45', '56'],
    ['40', '40'],
    ['55.1234567', '90'],
    ['', '77'],
    ['-2', '3'],
  ]) {
    assert.equal(alignedRange(market, selectedRange(market.price, 'custom', ...pair)), null)
  }
  for (const latest of [
    undefined,
    { ...market, slot: market.slot - 1 },
    { ...market, price: p.bounds.lower },
    { ...market, price: p.bounds.upper },
  ]) {
    assert.equal(planCurrent(p, latest, market.ts), false)
  }
  const now = market.ts + POOL_MAX_AGE_MS
  assert.equal(planCurrent(p, { ...market, slot: market.slot + 1, ts: now }, now), false)
})

test('the swap reference must match the intended USDC/SOL leg and tolerance', () => {
  const expected = { inputMint: USDC.mint, outputMint: SOL.mint, amount: '500000000', slippageBps: 50 }
  const quote = {
    inputMint: USDC.mint,
    outputMint: SOL.mint,
    inAmount: expected.amount,
    outAmount: '5000000000',
    otherAmountThreshold: '4975000000',
    slippageBps: 50,
    swapMode: 'ExactIn',
    routePlan: [{}],
  }
  assert.deepEqual(referenceOutput(quote, expected), { sol: 5, minimumSol: 4.975 })
  for (const patch of [
    { inputMint: SOL.mint },
    { outputMint: USDC.mint },
    { inAmount: '1' },
    { outAmount: '5e9' },
    { otherAmountThreshold: '1' },
    { otherAmountThreshold: '5000000001' },
    { slippageBps: 99 },
    { swapMode: 'ExactOut' },
    { routePlan: [] },
  ]) {
    assert.throws(() => referenceOutput({ ...quote, ...patch }, expected), /Inconsistent/)
  }
})

// Synthetic position, with known reference quantities for an actual Whirlpool snapshot.
const positionMint = new PublicKey(Buffer.alloc(32, 77))
const wallet = new PublicKey(Buffer.alloc(32, 88))
function syntheticPosition() {
  const data = Buffer.alloc(216)
  data.set([170, 188, 143, 228, 122, 64, 247, 208])
  data.set(new PublicKey(SOL_USDC_WHIRLPOOL).toBytes(), 8)
  data.set(positionMint.toBytes(), 40)
  data.writeBigUInt64LE(1_000_000_000_000n, 72)
  data.writeInt32LE(-30720, 88)
  data.writeInt32LE(-26252, 92)
  return { owner: new PublicKey(fixture.owner), data, executable: false }
}

test('individual LP accounts are filtered by program, PDA, pair, mint and legal ticks', () => {
  const key = positionAddress(positionMint)
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from('position'), positionMint.toBytes()],
    new PublicKey(fixture.owner),
  )
  assert.ok(pda.equals(key))
  assert.equal(decodePosition(wallet, syntheticPosition()), null)
  for (const patch of [{ executable: true }, { owner: wallet }, { data: Buffer.alloc(215) }])
    assert.equal(decodePosition(key, { ...syntheticPosition(), ...patch }), null)
  for (const offset of [0, 8, 40, 88, 92]) {
    const p = syntheticPosition()
    p.data[offset] ^= 1
    assert.equal(decodePosition(key, p), null)
  }
  const p = syntheticPosition()
  p.data.writeInt32LE(-30720, 92)
  assert.equal(decodePosition(key, p), null)
})

test('LP capital matches the Whirlpool reference in range and on both sides, excluding fees', async () => {
  const p = decodePosition(positionAddress(positionMint), syntheticPosition())
  const market = await read(account())
  const current = positionEstimate(p, market)
  assert.equal(current.inRange, true)
  near(current.sol, 439.226344061)
  near(current.usdc, 25428.320973, 0.000002)
  const below = positionEstimate(p, { ...market, tick: p.lower - 1, price: 40 })
  near(below.sol, 930.033947539)
  near(below.usdc, 0)
  assert.equal(below.inRange, false)
  const above = positionEstimate(p, { ...market, tick: p.upper, price: 90 })
  near(above.sol, 0)
  near(above.usdc, 53880.223989, 0.000002)
  assert.equal(above.inRange, false)
})

function token(owner, programId, mint, amount = 1n) {
  const data = Buffer.alloc(109)
  data.set(mint.toBytes())
  data.set(owner.toBytes(), 32)
  data.writeBigUInt64LE(amount, 64)
  data[108] = 1
  return { account: { owner: programId, executable: false, data } }
}
test('looks up each token program, drops other owners and fungible balances, deduplicates mints', async () => {
  for (const filter of OWNER_PROGRAMS) {
    const calls = []
    const tokens = {
      async getTokenAccountsByOwner(owner, { programId }, options) {
        assert.ok(owner.equals(wallet))
        assert.deepEqual(options, { commitment: 'confirmed', dataSlice: { offset: 0, length: 109 } })
        calls.push(programId.toBase58())
        const row = token(owner, programId, positionMint)
        return {
          value:
            programId.toBase58() === filter
              ? [row, row, token(positionMint, programId, wallet), token(owner, programId, wallet, 2n)]
              : [],
        }
      },
    }
    const accounts = {
      async getMultipleAccountsInfo(keys, commitment) {
        assert.equal(commitment, 'confirmed')
        assert.deepEqual(keys, [positionAddress(positionMint)])
        return [syntheticPosition()]
      },
    }
    const result = await readPositions(tokens, accounts, wallet.toBase58())
    assert.deepEqual(calls, OWNER_PROGRAMS)
    assert.equal(result.positions.length, 1)
    assert.equal(result.positions[0].liquidity, 1_000_000_000_000n)
    assert.equal(result.partial, false)
  }
})

test('position lookup limits work, shows partial results and never treats an RPC failure as an empty wallet', async () => {
  const tokens = {
    async getTokenAccountsByOwner(owner, { programId }) {
      return {
        value: Array.from({ length: 31 }, (_, i) => token(owner, programId, new PublicKey(Buffer.alloc(32, i)))),
      }
    },
  }
  const sizes = []
  const accounts = {
    async getMultipleAccountsInfo(keys) {
      sizes.push(keys.length)
      return keys.map(() => null)
    },
  }
  assert.deepEqual(await readPositions(tokens, accounts, wallet.toBase58()), { positions: [], partial: true })
  assert.deepEqual(sizes, [10, 10, 10])
  await assert.rejects(
    readPositions(
      tokens,
      {
        async getMultipleAccountsInfo() {
          return []
        },
      },
      wallet.toBase58(),
    ),
    /Incomplete/,
  )
  await assert.rejects(
    readPositions(
      {
        async getTokenAccountsByOwner() {
          throw Error('Unavailable')
        },
      },
      accounts,
      wallet.toBase58(),
    ),
    /Unavailable/,
  )
})

function fullToken(owner = wallet, program = OWNER_PROGRAMS[0], amount = 1n) {
  const a = token(owner, new PublicKey(program), positionMint, amount).account
  a.data = Buffer.concat([a.data, Buffer.alloc(56)])
  return a
}

test('web discovery treats Jupiter as a hint and verifies both accounts on Solana', async (t) => {
  const key = positionAddress(positionMint)
  const tokenAddress = new PublicKey(Buffer.alloc(32, 99))
  const row = { account: tokenAddress.toBase58(), amount: '1', decimals: 0 }
  const index = { tokens: { [positionMint.toBase58()]: [row], [SOL.mint]: [{ ...row, decimals: 9 }] } }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.jup.ag/ultra/v1/holdings/' + wallet.toBase58())
    assert.equal(init.credentials, 'omit')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.redirect, 'error')
    assert.equal(init.referrerPolicy, 'no-referrer')
    return Response.json(index)
  })
  const verify = async (tokenAccount) =>
    verifiedPositions(
      {
        async getMultipleAccountsInfo(keys, level) {
          assert.deepEqual(keys, [key, tokenAddress])
          assert.equal(level, 'confirmed')
          return [syntheticPosition(), tokenAccount]
        },
      },
      wallet.toBase58(),
    )
  for (const program of OWNER_PROGRAMS) {
    const result = await verify(fullToken(wallet, program))
    assert.equal(result.positions.length, 1)
    assert.equal(result.positions[0].mint, positionMint.toBase58())
  }
  const otherMint = fullToken()
  otherMint.data[0] ^= 1
  for (const wrong of [
    null,
    otherMint,
    fullToken(positionMint),
    fullToken(wallet, OWNER_PROGRAMS[0], 2n),
    fullToken(wallet, fixture.owner),
    { ...fullToken(), executable: true },
  ]) {
    assert.equal((await verify(wrong)).positions.length, 0)
  }
})

test('manual key accepts the position or mint and only uses associated accounts without Jupiter', async (t) => {
  const spy = t.mock.method(globalThis, 'fetch', () => {
    throw Error('Unexpected index request')
  })
  const pda = positionAddress(positionMint)
  const atas = OWNER_PROGRAMS.map(
    (programId) =>
      PublicKey.findProgramAddressSync(
        [wallet.toBuffer(), new PublicKey(programId).toBuffer(), positionMint.toBuffer()],
        new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'),
      )[0],
  )
  for (const requested of [pda, positionMint]) {
    const reader = {
      async getMultipleAccountsInfo(keys) {
        if (keys.length === 1) {
          assert.ok(keys[0].equals(requested))
          return [requested.equals(pda) ? syntheticPosition() : null]
        }
        assert.deepEqual(keys, [pda, atas[0], pda, atas[1]])
        return [syntheticPosition(), null, syntheticPosition(), fullToken(wallet, OWNER_PROGRAMS[1])]
      },
    }
    const result = await verifiedPositions(reader, wallet.toBase58(), requested.toBase58())
    assert.equal(result.positions.length, 1)
    assert.equal(result.positions[0].address, pda.toBase58())
  }
  assert.equal(spy.mock.callCount(), 0)
})

test('index failures are not empty portfolios, and address discovery is bounded', async (t) => {
  let reply
  t.mock.method(globalThis, 'fetch', async () => reply)
  const sizes = []
  const reader = {
    async getMultipleAccountsInfo(keys) {
      sizes.push(keys.length)
      return keys.map(() => null)
    },
  }
  for (const bad of [
    new Response(null, { status: 429 }),
    Response.json({}),
    Response.json({ tokens: [] }),
    Response.json({ tokens: { [SOL.mint]: [{}] } }),
  ]) {
    reply = bad
    await assert.rejects(verifiedPositions(reader, wallet.toBase58()))
  }
  reply = Response.json({ tokens: {} })
  assert.deepEqual(await verifiedPositions(reader, wallet.toBase58()), { positions: [], partial: false })
  const tokens = {}
  for (let i = 1; i <= 31; i++)
    tokens[new PublicKey(Buffer.alloc(32, i)).toBase58()] = [{ amount: '1', decimals: 0, account: wallet.toBase58() }]
  reply = Response.json({ tokens })
  assert.deepEqual(await verifiedPositions(reader, wallet.toBase58()), { positions: [], partial: true })
  assert.deepEqual(sizes, [10, 10, 10, 10, 10, 10])
})
