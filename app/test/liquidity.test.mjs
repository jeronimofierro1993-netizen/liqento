import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PublicKey } from '@solana/web3.js'
import { pilotRange, previewBudget, previewLiquidity } from '../lib/liquidity.ts'
import { readWhirlpool, SOL_USDC_WHIRLPOOL } from '../lib/orca-pool.ts'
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
  for (const offset of [0, 101, 181]) {
    const value = account()
    value.data[offset] ^= 1
    await assert.rejects(read(value), /layout or token pair/)
  }
})

test('rejects missing spacing, empty liquidity, zero price and inconsistent tick', async () => {
  for (const [offset, length] of [
    [41, 2],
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
