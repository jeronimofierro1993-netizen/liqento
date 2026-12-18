// Optional integration test. Only public account reads go to the network.
// All signed instructions are processed inside LiteSVM with a fresh disposable wallet.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { Keypair, PublicKey, Connection } from '@solana/web3.js'
import { getBase58Decoder } from '@solana/codecs-strings'
import { PROGRAM, OWNER_PROGRAMS, SOL_USDC_WHIRLPOOL, SOL_VAULT, USDC_VAULT, readWhirlpool } from '../lib/orca-pool.ts'
import { planDeposit } from '../lib/liquidity.ts'
import { depositTransaction, depositAccounts, depositCaps, simulateDeposit } from '../lib/orca-deposit.ts'
import { SOL, USDC } from '../lib/tokens.ts'
import { authorizeDeposit, depositStatus } from '../lib/submit-deposit.ts'
const requireTest = createRequire(resolve(process.argv[2] ?? '.', 'package.json'))
const { LiteSVM, FailedTransactionMetadata } = requireTest('litesvm')
const { getTransactionDecoder } = requireTest('@solana/kit')
const net = new Connection('https://solana-rpc.publicnode.com', 'confirmed')
const executable = await net.getAccountInfo(new PublicKey(PROGRAM))
assert.ok(executable.executable && executable.owner.toString() === 'BPFLoaderUpgradeab1e11111111111111111111111')
const implementation = await net.getAccountInfo(new PublicKey(executable.data.subarray(4, 36)))
assert.ok(implementation.owner.equals(executable.owner))
const binary = implementation.data.subarray(45)
assert.equal(binary.subarray(0, 4).toString('hex'), '7f454c46')
const price = await readWhirlpool(net, SOL_USDC_WHIRLPOOL, SOL, USDC)
const sample = planDeposit(price, '1000', { lower: price.price * 0.8, upper: price.price * 1.25 })
const { lower, upper, oracle, swapTicks } = depositAccounts(PublicKey.default, sample)
const keys = [
  ...[SOL_USDC_WHIRLPOOL, SOL_VAULT, USDC_VAULT, USDC.mint].map((s) => new PublicKey(s)),
  lower,
  upper,
  oracle,
  ...swapTicks,
]
const snapshot = await net.getMultipleAccountsInfoAndContext(keys, 'confirmed')
const market = await readWhirlpool(
  { getAccountInfoAndContext: () => ({ value: snapshot.value[0], context: snapshot.context }) },
  SOL_USDC_WHIRLPOOL,
  SOL,
  USDC,
)
const records = snapshot.value.map(
  (a, i) =>
    a && { address: keys[i].toBase58(), data: a.data, programAddress: a.owner.toBase58(), lamports: a.lamports },
)
const bounds = sample.bounds
console.log('Solana snapshot', market.slot)
for (const amount of ['1', '50.000001', '1000', 'rollback']) {
  const desired = { lower: bounds.lower * 1.00001, upper: bounds.upper * 0.99999 }
  const vm = new LiteSVM()
  const clock = vm.getClock()
  const last = records[0].data.readBigUInt64LE(261)
  clock.unixTimestamp = last + 1n
  clock.slot = BigInt(market.slot)
  vm.setClock(clock)
  vm.addProgram(PROGRAM, binary)
  const account = (address, data, programAddress, lamports = 3000000n) =>
    vm.setAccount({ address, data, programAddress, lamports, executable: false })
  for (const r of records) if (r) account(r.address, r.data, r.programAddress, BigInt(r.lamports))
  const wrapped = Buffer.alloc(82)
  wrapped[44] = 9
  wrapped[45] = 1
  account(SOL.mint, wrapped, OWNER_PROGRAMS[0])
  const wallet = Keypair.generate(),
    mint = Keypair.generate()
  const owner = wallet.publicKey
  const plan = planDeposit(market, amount === 'rollback' ? '1000' : amount, desired)
  const { usdcAccount, solAccount } = depositAccounts(owner, plan)
  const caps = depositCaps(plan)
  const usd = Buffer.alloc(165)
  usd.set(new PublicKey(USDC.mint).toBytes())
  usd.set(owner.toBytes(), 32)
  usd.writeBigUInt64LE(caps.total, 64)
  usd[108] = 1
  account(usdcAccount.toString(), usd, OWNER_PROGRAMS[0])
  const funds = 3_000_000_000n
  vm.airdrop(owner.toString(), funds)

  const read = (address) => {
    const r = vm.getAccount(address.toString())
    return r.exists
      ? {
          data: Buffer.from(r.data),
          lamports: Number(r.lamports),
          executable: r.executable,
          owner: new PublicKey(r.programAddress),
        }
      : null
  }
  const context = { slot: market.slot }
  let approved = false
  const rpc = {
    getGenesisHash: async () => '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
    getMultipleAccountsInfoAndContext: async (keys) => ({ context, value: keys.map(read) }),
    getAccountInfoAndContext: async (key) => ({ context, value: read(key) }),
    getLatestBlockhashAndContext: async () => ({
      context,
      value: { blockhash: vm.latestBlockhash(), lastValidBlockHeight: 200 },
    }),
    getBlockHeight: async () => 40,
    getFeeForMessage: async () => ({ context, value: 10000 }),
    simulateTransaction: async (tx, config) => {
      const encoded = getTransactionDecoder().decode(tx.serialize())
      const res = vm.withSigverify(false).simulateTransaction(encoded)
      vm.withSigverify(true)
      if (res instanceof FailedTransactionMetadata) throw Error(res.meta().logs().slice(-5).join(' '))
      const rows = res.postAccounts()
      const accounts = config.accounts.addresses.map((k) => {
        const a = rows.find((r) => r.address === k)
        if (!a || a.lamports === 0n) return null
        return {
          data: [Buffer.from(a.data).toString('base64'), 'base64'],
          owner: a.programAddress,
          lamports: Number(a.lamports),
          executable: a.executable,
        }
      })
      return { value: { err: null, accounts }, context }
    },
    sendRawTransaction: async (bytes) => {
      const decoded = getTransactionDecoder().decode(bytes)
      const sent = vm.sendTransaction(decoded)
      if (sent instanceof FailedTransactionMetadata) throw Error(sent.meta().logs().slice(-4).join(' '))
      approved = true
      return getBase58Decoder().decode(decoded.signatures[owner.toString()])
    },
    getSignatureStatuses: async () => ({
      value: [approved ? { slot: market.slot, confirmationStatus: 'confirmed', err: null } : null],
    }),
  }
  if (amount === 'rollback') {
    const { transaction, position, nft } = depositTransaction(plan, owner, mint.publicKey, vm.latestBlockhash(), true)
    // Break only the last Whirlpool instruction, after swap and position creation.
    transaction.message.compiledInstructions[4].data.fill(0, 41, 57)
    transaction.sign([wallet, mint])
    const result = vm.sendTransaction(getTransactionDecoder().decode(transaction.serialize()))
    assert.ok(result instanceof FailedTransactionMetadata)
    assert.equal(
      result
        .meta()
        .logs()
        .filter((l) => l === 'Program ' + PROGRAM + ' success').length,
      2,
    )
    assert.equal(read(usdcAccount).data.readBigUInt64LE(64), caps.total)
    for (const key of [nft, position, solAccount]) assert.equal(read(key), null)
    console.log('Rolled back. Network fee in lamports', funds - vm.getAccount(owner.toString()).lamports)
    continue
  }
  const review = await simulateDeposit(rpc, plan, owner)
  const result = await authorizeDeposit(
    rpc,
    review,
    () => owner.toString(),
    async (t) => {
      t.sign([wallet])
      return t
    },
    async () => {},
  )
  const status = await depositStatus(rpc, result.receipt)
  assert.ok(result.acknowledged)
  assert.equal(status, 'confirmed')
  assert.equal(read(usdcAccount).data.readBigUInt64LE(64), caps.total - BigInt(review.spent))
  assert.equal(read(solAccount), null)
  console.log({ amount, spent: review.spent, fee: review.feeLamports, rent: review.accountRent, status })
}
