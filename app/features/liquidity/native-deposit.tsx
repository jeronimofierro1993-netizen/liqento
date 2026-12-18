import { useState, useEffect, useRef } from 'react'
import { Pressable, Text, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useQueryClient } from '@tanstack/react-query'
import { WalletButton } from '@/features/wallet/wallet-button'
import { ui } from '@/components/discovery'
import { appStyles as a, colors as c } from '@/constants/app-styles'
import { depositCaps, simulateDeposit, DepositError, type CheckedDeposit } from '@/lib/orca-deposit'
import { authorizeDeposit, readyToSign } from '@/lib/submit-deposit'
import { useDepositReceipt } from '@/lib/use-deposit-receipt'
import { planCurrent, type DepositPlan, type PlanMarket } from '@/lib/liquidity'

export function NativeDeposit({
  review,
  market,
  close,
}: {
  review: DepositPlan
  market?: PlanMarket
  close: () => void
}) {
  const { account, connection, signTransactions } = useMobileWallet()
  const owner = account?.address.toString()
  const active = useRef(owner)
  const mounted = useRef(false)
  useEffect(() => {
    active.current = owner
  }, [owner])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const client = useQueryClient()
  const { loading, receipt, status, record, clear, unavailable } = useDepositReceipt(connection, AsyncStorage, owner)
  const [checked, setChecked] = useState<CheckedDeposit | null>(null)
  const [busy, setBusy] = useState('')
  const inFlight = useRef(false)
  const [error, setError] = useState('')
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (status.data === 'confirmed') {
      void client.invalidateQueries({ queryKey: ['wallet-balances'] })
      void client.invalidateQueries({ queryKey: ['orca-owned', owner] })
    }
  }, [client, owner, status.data])
  const valid = planCurrent(review, market)
  const cap = (() => {
    try {
      return depositCaps(review)
    } catch {
      return null
    }
  })()
  const ready = checked?.plan === review && checked.owner === owner && readyToSign(checked)
  async function onAction() {
    if (!valid || !account || inFlight.current || receipt || loading || unavailable) return
    inFlight.current = true
    setError('')
    try {
      if (!ready || !checked) {
        setBusy('Simulating on Solana…')
        setChecked(await simulateDeposit(connection, review, account.address))
      } else {
        setBusy('Check the transaction in your wallet…')
        await authorizeDeposit(
          connection,
          checked,
          () => (mounted.current ? active.current : undefined),
          (tx) => signTransactions(tx),
          record,
        )
      }
    } catch (err) {
      setChecked(null)
      const code = err instanceof DepositError ? err.code : null
      setError(
        code === 'funds'
          ? 'Insufficient USDC in your associated token account.'
          : code === 'expired'
            ? 'Price or approval expired. Review the deposit again.'
            : code === 'arrays'
              ? 'This range needs additional accounts. Choose another range.'
              : code === 'wallet'
                ? 'Check the selected Solana account.'
                : ready
                  ? 'Approval canceled or could not be verified. No automatic retry.'
                  : 'The deposit could not be verified. Check your SOL balance, range and network.',
      )
    } finally {
      inFlight.current = false
      setBusy('')
    }
  }
  if (receipt)
    return (
      <View style={{ gap: 12 }}>
        <Text style={ui.section}>
          {status.data === 'confirmed'
            ? 'Position opened'
            : status.data === 'failed'
              ? 'Transaction failed'
              : status.data === 'expired'
                ? 'Expired without confirmation. Verify the signature and position in your wallet.'
                : status.data === 'unverified'
                  ? 'Transaction confirmed. Check the position.'
                  : 'Awaiting confirmation'}
        </Text>
        <Text selectable style={a.label}>
          Signature · {receipt.signature}
        </Text>
        <Text selectable style={a.label}>
          Position · {receipt.position}
        </Text>
        {status.data === 'confirmed' || status.data === 'failed' ? (
          <Pressable
            onPress={async () => {
              await clear()
              close()
            }}
          >
            <Text style={ui.link}>Done</Text>
          </Pressable>
        ) : (
          <>
            <Text style={ui.note}>Do not submit another deposit until you verify the result.</Text>
            <Pressable onPress={() => void status.refetch()}>
              <Text style={ui.link}>Check status</Text>
            </Pressable>
            {status.data === 'expired' && (
              <Pressable
                disabled={status.isFetching || status.isError}
                onPress={async () => {
                  await clear()
                  close()
                }}
              >
                <Text style={ui.link}>I verified no position was opened. Dismiss receipt</Text>
              </Pressable>
            )}
          </>
        )}
      </View>
    )
  return (
    <>
      <Text style={ui.section}>Review deposit · SOL / USDC</Text>
      <Text style={a.value}>Up to {review.budget} USDC</Text>
      <Text style={ui.note}>
        {review.bounds.lower.toFixed(6)} – {review.bounds.upper.toFixed(6)} USDC per SOL
      </Text>
      {cap && (
        <Text style={ui.note}>
          Swap {Number(cap.swap) / 1e6} USDC for at least {Number(cap.minSol) / 1e9} SOL and supply up to{' '}
          {Number(cap.maxB) / 1e6} USDC. The 0.5% limit includes fees and price impact. Any remainder stays in your
          wallet.
        </Text>
      )}
      <Text style={a.label}>
        Orca on Solana Mainnet. One transaction opens the position. You can lose value. You need SOL for accounts and
        network fees, even a failed attempt can cost SOL. Cancel if you see a security warning.
      </Text>
      <WalletButton />
      {unavailable && <Text style={a.textDanger}>Pending transactions could not be checked.</Text>}
      {!busy && (!cap || !valid) && (
        <Text style={a.textDanger}>Price expired or range unavailable. Refresh to continue.</Text>
      )}
      {ready && checked && (
        <Text style={ui.note}>
          Simulation · {Number(checked.spent) / 1e6} USDC used. Network {checked.feeLamports / 1e9} SOL · Account
          funding {checked.accountRent / 1e9} SOL. A temporary account may require additional SOL.
        </Text>
      )}
      {error && <Text style={a.textDanger}>{error}</Text>}
      {account && valid && cap && !unavailable && (
        <Pressable
          accessibilityRole="button"
          disabled={!!busy || loading}
          onPress={() => void onAction()}
          style={{ backgroundColor: c.primary, padding: 15, borderRadius: 18, alignItems: 'center' }}
        >
          <Text style={{ color: c.onPrimary, fontWeight: '700' }}>
            {busy ||
              (loading ? 'Checking pending deposits…' : ready ? 'Review and sign in wallet' : 'Simulate deposit')}
          </Text>
        </Pressable>
      )}
      {busy && (!valid || !account) && <Text style={ui.note}>{busy}</Text>}
      {!busy && (
        <Pressable onPress={close}>
          <Text style={ui.link}>Back to estimate</Text>
        </Pressable>
      )}
    </>
  )
}
