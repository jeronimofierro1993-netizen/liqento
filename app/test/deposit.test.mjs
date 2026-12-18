import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js'
import { getBase58Decoder } from '@solana/codecs-strings'
import { readWhirlpool, SOL_USDC_WHIRLPOOL, PROGRAM, OWNER_PROGRAMS } from '../lib/orca-pool.ts'
import { planDeposit } from '../lib/liquidity.ts'
import { SOL, USDC } from '../lib/tokens.ts'
import { planLink, incomingPlan } from '../lib/deposit-link.ts'
import { depositTransaction, depositCaps, simulateDeposit } from '../lib/orca-deposit.ts'
import { authorizeDeposit, depositStatus } from '../lib/submit-deposit.ts'
import { isSimulationRequest, isReadRequest, simulationConnection } from '../browser/read-only.ts'

const fixture = JSON.parse(readFileSync(new URL('./fixtures/sol-usdc.json', import.meta.url)))
const pool = { owner: new PublicKey(fixture.owner), executable: false, data: Buffer.from(fixture.data, 'base64') }
const context = { slot: fixture.slot }
const fakeLife = { blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 100 }
const create = async (input = '1000') => {
  const market = await readWhirlpool(
    { getAccountInfoAndContext: () => ({ context, value: pool }) },
    SOL_USDC_WHIRLPOOL,
    SOL,
    USDC,
  )
  const plan = planDeposit(market, input, { lower: market.price * 0.8, upper: market.price * 1.25 })
  const wallet = Keypair.generate(),
    mint = Keypair.generate()
  const owner = wallet.publicKey
  const { transaction, position, ixs } = depositTransaction(plan, owner, mint.publicKey, fakeLife.blockhash, true)
  const checked = {
    plan,
    owner: owner.toString(),
    mint,
    position: { address: position.toString(), mint: mint.publicKey.toString() },
    slot: market.slot,
    life: fakeLife,
    createdAt: Date.now(),
    unwrap: true,
    message: transaction.message.serialize(),
  }
  return { plan, wallet, mint, owner, transaction, checked, ixs }
}
test('the exact USDC budget is split once and the swap floor is also the LP cap on SOL', async () => {
  for (const input of ['1', '7,123456', '1000', '999999999.999999']) {
    const { plan, ixs, transaction, owner, mint } = await create(input)
    const c = depositCaps(plan)
    assert.equal(c.swap + c.maxB, BigInt(plan.budgetUnits))
    assert.ok(c.minSol > 0n)
    assert.equal(ixs[2].data.readBigUInt64LE(8), c.swap)
    assert.equal(ixs[2].data.readBigUInt64LE(16), c.minSol)
    assert.equal(ixs[4].data.readBigUInt64LE(9), c.minSol)
    assert.equal(ixs[4].data.readBigUInt64LE(17), c.maxB)
    assert.ok(transaction.serialize().length <= 1232)
    assert.ok(transaction.signatures.every((s) => s.every((b) => b === 0)))
    assert.equal(transaction.message.header.numRequiredSignatures, 2)
    assert.ok(transaction.message.staticAccountKeys[0].equals(owner))
    assert.ok(transaction.message.staticAccountKeys[1].equals(mint.publicKey))
    assert.deepEqual(
      ixs.slice(2, 5).map((i) => i.programId.toString()),
      Array(3).fill(PROGRAM),
    )
    assert.ok(ixs[3].keys[1].pubkey.equals(owner))
    assert.ok(ixs.at(-1).keys[1].pubkey.equals(owner))
  }
})
test('the existing WSOL account path never creates or closes it', async () => {
  const { plan, owner, mint } = await create()
  const { ixs } = depositTransaction(plan, owner, mint.publicKey, fakeLife.blockhash, false)
  assert.equal(ixs.length, 4)
  assert.ok(ixs.slice(1).every((i) => i.programId.toString() === PROGRAM))
  assert.throws(() => depositCaps({ ...plan, budgetUnits: '1000000001' }), /integrity/)
  assert.throws(() => depositCaps({ ...plan, bounds: { ...plan.bounds, tickLower: 1 } }), /range/)
})
test('a QR carries only editable integer amounts and valid ticks, never a transaction', async () => {
  const { plan } = await create('20,123456')
  const u = new URL(planLink(plan))
  assert.equal(u.protocol, 'liqento:')
  assert.equal(u.host, 'liquidity')
  const query = Object.fromEntries(u.searchParams)
  assert.deepEqual(incomingPlan(query), {
    amount: '20.123456',
    lower: plan.bounds.tickLower,
    upper: plan.bounds.tickUpper,
  })
  for (const bad of [
    { callback: 'https://invalid.test' },
    { units: '0' },
    { units: '1e19' },
    { lo: -12 },
    { hi: '3' },
    { hi: query.lo },
    { lo: ['-28'] },
    { units: '1'.repeat(17) },
  ]) {
    assert.equal(incomingPlan({ ...query, ...bad }), null)
  }
})
test('only the dedicated simulation reader accepts unsigned simulations and rejects transmission', async (t) => {
  const { transaction, owner, wallet, mint } = await create()
  const config = {
    commitment: 'confirmed',
    sigVerify: false,
    replaceRecentBlockhash: false,
    minContextSlot: fixture.slot,
    accounts: { encoding: 'base64', addresses: Array(8).fill(owner.toString()) },
  }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.equal(init.credentials, 'omit')
    assert.ok(isSimulationRequest(init.body))
    assert.ok(!isReadRequest(init.body))
    const msg = JSON.parse(init.body)
    calls.push(msg.method)
    const result =
      msg.method === 'getGenesisHash'
        ? 'hash'
        : {
            context,
            value:
              msg.method === 'getLatestBlockhash'
                ? fakeLife
                : msg.method === 'getFeeForMessage'
                  ? 10000
                  : { err: null, logs: [] },
          }
    return Response.json({ jsonrpc: '2.0', id: msg.id, result })
  })
  const rpc = simulationConnection()
  await rpc.getGenesisHash()
  await rpc.getLatestBlockhashAndContext({ commitment: 'confirmed', minContextSlot: fixture.slot })
  await rpc.getFeeForMessage(transaction.message, 'confirmed')
  await rpc.simulateTransaction(transaction, config)
  await assert.rejects(rpc.simulateTransaction(transaction, { ...config, sigVerify: true }), /no permitida/)
  transaction.sign([mint, wallet])
  await assert.rejects(rpc.simulateTransaction(transaction, config), /no permitida/)
  for (const method of ['sendTransaction', 'signTransaction', 'requestAirdrop', 'signMessage']) {
    assert.equal(isSimulationRequest(JSON.stringify({ jsonrpc: '2.0', method, params: [] })), false)
  }
  assert.deepEqual(calls, ['getGenesisHash', 'getLatestBlockhash', 'getFeeForMessage', 'simulateTransaction'])
})
test('stale price, another cluster or no USDC stop before simulation', async () => {
  const { plan, owner } = await create()
  const rpc = {
    getGenesisHash: () => 'other',
    getMultipleAccountsInfoAndContext: () => ({
      context,
      value: [{ owner: PublicKey.default, data: Buffer.alloc(0) }, null, null, null, null, pool],
    }),
  }
  await assert.rejects(simulateDeposit(rpc, plan, owner), /network/)
  rpc.getGenesisHash = () => '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
  await assert.rejects(simulateDeposit(rpc, plan, owner), /funds/)
  await assert.rejects(simulateDeposit(rpc, { ...plan, market: { ...plan.market, ts: 1 } }, owner), /expired/)
})
test('changed wallet, altered message, expired blockhash, rejection and storage failures never transmit', async () => {
  for (const fault of [
    'wallet',
    'changed',
    'block',
    'cancel',
    'storage',
    'changed-after',
    'expired',
    'bad-signature',
  ]) {
    const { checked, wallet } = await create()
    let sent = 0,
      active = checked.owner
    if (fault === 'expired') checked.createdAt -= 30001
    const rpc = { getBlockHeight: async () => (fault === 'block' ? 100 : 10), sendRawTransaction: async () => sent++ }
    const sign = async (tx) => {
      if (fault === 'cancel') throw Error('rejected')
      if (fault === 'changed') tx.message.recentBlockhash = PublicKey.unique().toString()
      if (fault === 'changed-after') active = 'different'
      tx.sign([wallet])
      if (fault === 'bad-signature') tx.signatures[0][0] ^= 1
      return tx
    }
    await assert.rejects(
      authorizeDeposit(
        rpc,
        checked,
        () => (fault === 'wallet' ? undefined : active),
        sign,
        async () => {
          if (fault === 'storage') throw Error('storage')
        },
      ),
    )
    assert.equal(sent, 0)
  }
})
test('record before sending once, treat missing acknowledgement as pending, verify the position before success', async () => {
  const { checked, wallet } = await create()
  let receipt,
    count = 0
  const rpc = {
    getBlockHeight: async () => 5,
    sendRawTransaction: async (bytes, options) => {
      count++
      assert.equal(options.skipPreflight, false)
      const tx = VersionedTransaction.deserialize(bytes)
      assert.equal(getBase58Decoder().decode(tx.signatures[0]), receipt.signature)
      throw Error('timeout')
    },
  }
  const submit = () =>
    authorizeDeposit(
      rpc,
      checked,
      () => checked.owner,
      async (tx) => {
        tx.sign([wallet])
        return tx
      },
      async (r) => {
        receipt = r
      },
    )
  const r = await submit()
  assert.equal(r.acknowledged, false)
  assert.equal(r.receipt.signature, receipt.signature)
  assert.equal(receipt.lastValidBlockHeight, fakeLife.lastValidBlockHeight)
  await assert.rejects(submit(), /expired/)
  assert.equal(count, 1)
  let status = null
  const reader = {
    getEpochInfo: () => ({ blockHeight: 100, absoluteSlot: fixture.slot }),
    getSignatureStatuses: () => ({ value: [status] }),
    getAccountInfoAndContext: () => ({ value: null }),
  }
  assert.equal(await depositStatus(reader, receipt), 'pending')
  status = { confirmationStatus: 'processed' }
  assert.equal(await depositStatus(reader, receipt), 'pending')
  status = { confirmationStatus: 'confirmed', err: 'failed' }
  assert.equal(await depositStatus(reader, receipt), 'failed')
  status = { confirmationStatus: 'confirmed', slot: fixture.slot }
  assert.equal(await depositStatus(reader, receipt), 'unverified')
  const data = Buffer.alloc(216)
  data.set([170, 188, 143, 228, 122, 64, 247, 208])
  data.set(new PublicKey(SOL_USDC_WHIRLPOOL).toBuffer(), 8)
  data.set(checked.mint.publicKey.toBuffer(), 40)
  data.writeBigUInt64LE(1000n, 72)
  data.writeInt32LE(-30720, 88)
  data.writeInt32LE(-26252, 92)
  reader.getAccountInfoAndContext = () => ({ value: { data, owner: new PublicKey(PROGRAM) } })
  assert.equal(await depositStatus(reader, receipt), 'confirmed')
  assert.equal(await depositStatus(reader, { ...receipt, mint: OWNER_PROGRAMS[0] }), 'unverified')
})
test('an ambiguous send expires only with fresh history and a missing finalized position', async () => {
  const { checked } = await create()
  const receipt = {
    signature: 'test',
    position: checked.position.address,
    mint: checked.position.mint,
    lastValidBlockHeight: 100,
  }
  let at = 0
  let account = null
  let historySlot = fixture.slot
  const rpc = {
    getEpochInfo: (level) => {
      assert.equal(level, 'finalized')
      return { blockHeight: 101, absoluteSlot: fixture.slot }
    },
    getSignatureStatuses: () => ({ context: { slot: historySlot }, value: [null] }),
    getAccountInfoAndContext: (_key, options) => {
      at++
      assert.equal(options.commitment, 'finalized')
      assert.equal(options.minContextSlot, fixture.slot)
      return { context, value: account }
    },
  }
  assert.equal(await depositStatus(rpc, receipt), 'expired')
  account = { data: Buffer.alloc(0) }
  assert.equal(await depositStatus(rpc, receipt), 'pending')
  historySlot--
  account = null
  assert.equal(await depositStatus(rpc, receipt), 'pending')
  let reads = 0
  rpc.getSignatureStatuses = () => ({
    context,
    value: [reads++ ? { confirmationStatus: 'finalized', err: 'failed' } : null],
  })
  assert.equal(await depositStatus(rpc, receipt), 'failed')
  assert.equal(at, 2)
})
