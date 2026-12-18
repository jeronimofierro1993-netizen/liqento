import { VersionedTransaction, PublicKey, type Connection } from '@solana/web3.js'
import { getBase58Decoder } from '@solana/codecs-strings'
import { ed25519 } from '@noble/curves/ed25519'
import { depositTransaction, DepositError, type CheckedDeposit } from './orca-deposit.ts'
import { planCurrent, recentRead } from './liquidity.ts'
import { decodePosition } from './orca-pool.ts'

type Writer = Pick<Connection, 'getBlockHeight' | 'sendRawTransaction'>
type Reader = Pick<Connection, 'getSignatureStatuses' | 'getAccountInfoAndContext' | 'getEpochInfo'>
export type Receipt = { signature: string; position: string; mint: string; lastValidBlockHeight: number }
const used = new WeakSet<CheckedDeposit>()
export function readyToSign(review: CheckedDeposit) {
  return !used.has(review) && planCurrent(review.plan, review.plan.market) && recentRead(review.createdAt, 30000)
}
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

// Called only by the explicit final approval action. Persist the signature before sending,
// so an ambiguous RPC timeout cannot prompt a second deposit.
export async function authorizeDeposit(
  rpc: Writer,
  review: CheckedDeposit,
  active: () => string | undefined,
  sign: (transaction: VersionedTransaction) => Promise<VersionedTransaction>,
  record: (receipt: Receipt) => Promise<void>,
) {
  if (!readyToSign(review) || active() !== review.owner) throw new DepositError('expired')
  used.add(review)
  async function check() {
    const height = await rpc.getBlockHeight('confirmed')
    if (
      !Number.isSafeInteger(height) ||
      !Number.isSafeInteger(review.life.lastValidBlockHeight) ||
      height >= review.life.lastValidBlockHeight - 4 ||
      !planCurrent(review.plan, review.plan.market) ||
      !recentRead(review.createdAt, 30000) ||
      active() !== review.owner
    )
      throw new DepositError('expired')
  }
  await check()
  const { transaction, position } = depositTransaction(
    review.plan,
    new PublicKey(review.owner),
    review.mint.publicKey,
    review.life.blockhash,
    review.unwrap,
  )
  if (
    !equal(Uint8Array.from(transaction.message.serialize()), review.message) ||
    position.toString() !== review.position.address
  )
    throw new DepositError('integrity')
  transaction.sign([review.mint])
  const mintSignature = transaction.signatures[1].slice()
  const bytes = Uint8Array.from((await sign(transaction)).serialize())
  const signed = VersionedTransaction.deserialize(bytes)
  if (
    !equal(Uint8Array.from(signed.message.serialize()), review.message) ||
    signed.signatures.length !== 2 ||
    signed.signatures[0].length !== 64 ||
    !ed25519.verify(signed.signatures[0], review.message, new PublicKey(review.owner).toBytes(), { zip215: false }) ||
    !equal(signed.signatures[1], mintSignature)
  )
    throw new DepositError('integrity')
  const receipt = {
    signature: getBase58Decoder().decode(signed.signatures[0]),
    position: review.position.address,
    mint: review.position.mint,
    lastValidBlockHeight: review.life.lastValidBlockHeight,
  }
  await check()
  await record(receipt)
  if (active() !== review.owner) throw new DepositError('wallet')
  // The signed bytes are single-use. A failed response is not proof the network dropped them.
  try {
    const signature = await rpc.sendRawTransaction(bytes, {
      skipPreflight: false,
      preflightCommitment: 'confirmed',
      minContextSlot: review.slot,
      maxRetries: 0,
    })
    if (signature !== receipt.signature) return { receipt, acknowledged: false }
    return { receipt, acknowledged: true }
  } catch {
    return { receipt, acknowledged: false }
  }
}

export async function depositStatus(rpc: Reader, receipt: Receipt) {
  const lookup = () => rpc.getSignatureStatuses([receipt.signature], { searchTransactionHistory: true })
  let status = (await lookup()).value[0]
  if (status === null && Number.isSafeInteger(receipt.lastValidBlockHeight) && receipt.lastValidBlockHeight > 0) {
    // Never assume a send failed on a timeout. Check both history and the unique
    // position past the valid block height, at or after the same finalized slot.
    const tip = await rpc.getEpochInfo('finalized')
    if (tip.blockHeight && tip.blockHeight > receipt.lastValidBlockHeight && Number.isSafeInteger(tip.absoluteSlot)) {
      const latest = await lookup()
      status = latest.value[0]
      if (status === null && latest.context.slot >= tip.absoluteSlot) {
        const account = await rpc.getAccountInfoAndContext(new PublicKey(receipt.position), {
          commitment: 'finalized',
          minContextSlot: tip.absoluteSlot,
        })
        if (account.context.slot >= tip.absoluteSlot && account.value === null) return 'expired'
      }
    }
  }
  if (!status || !['confirmed', 'finalized'].includes(status.confirmationStatus ?? '')) return 'pending'
  if (status.err) return 'failed'
  const address = new PublicKey(receipt.position)
  const lp = await rpc.getAccountInfoAndContext(address, { commitment: 'confirmed', minContextSlot: status.slot })
  const decoded = decodePosition(address, lp.value)
  return decoded?.mint === receipt.mint && decoded.liquidity > 0n ? 'confirmed' : 'unverified'
}
