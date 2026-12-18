import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { Stack, useFocusEffect } from 'expo-router'
import { useState, useEffect, useCallback } from 'react'
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { AppModeToggle, useAppMode } from '@/components/app-mode'
import { ui } from '@/components/discovery'
import { appStyles as a, colors as c } from '@/constants/app-styles'
import {
  alignedRange,
  selectedRange,
  previewBudget,
  previewLiquidity,
  planCurrent,
  planDeposit,
  recentRead,
  POOL_REFRESH_MS,
  POOL_MAX_AGE_MS,
  type DepositPlan,
  type PriceBand,
  type RangeChoice,
} from '@/lib/liquidity'
import {
  readWhirlpool,
  SOL_USDC_WHIRLPOOL,
  ORCA_POOL_URL,
  ORCA_PORTFOLIO_URL,
  readPositions,
  positionEstimate,
} from '@/lib/orca-pool'
import { useDepositQuote } from '@/lib/use-deposit-quote'
import { formatAmount, SOL, USDC } from '@/lib/tokens'

const moves = [-30, -10, 0, 10, 40]
const money = (value: number) => `${formatAmount(value, 2)} USDC`

export default function LiquidityScreen() {
  const { account, connection } = useMobileWallet()
  const [focused, setFocused] = useState(false)
  const [active, setActive] = useState(AppState.currentState === 'active')
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, []),
  )
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => setActive(state === 'active'))
    return () => listener.remove()
  }, [])
  const onScreen = active && focused
  const [choice, setChoice] = useState<RangeChoice>('standard')
  const [floor, setFloor] = useState('')
  const [ceiling, setCeiling] = useState('')
  const [review, setReview] = useState<DepositPlan | null>(null)
  useEffect(() => {
    if (!review) return
    const remaining = review.market.ts + POOL_MAX_AGE_MS - Date.now()
    const timer = setTimeout(() => setReview(null), Math.max(0, remaining))
    return () => clearTimeout(timer)
  }, [review])
  const { isAdvanced } = useAppMode()
  const [amount, setAmount] = useState('100')
  const [move, setMove] = useState(-10)
  const pool = useQuery({
    queryKey: ['orca-preview', SOL_USDC_WHIRLPOOL],
    queryFn: () => readWhirlpool(connection, SOL_USDC_WHIRLPOOL, SOL, USDC),
    enabled: onScreen,
    refetchInterval: POOL_REFRESH_MS,
    staleTime: POOL_MAX_AGE_MS,
    refetchOnReconnect: true,
    retry: false,
  })
  const budget = previewBudget(amount)
  const market =
    onScreen &&
    !pool.isError &&
    !pool.isStale &&
    !pool.isPaused &&
    pool.data &&
    recentRead(pool.data.ts, POOL_MAX_AGE_MS)
      ? pool.data
      : undefined
  const desired = market && selectedRange(market.price, choice, floor, ceiling)
  const range = market && desired && alignedRange(market, desired)
  const plan = market && desired && planDeposit(market, amount, desired)
  const validReview = review && planCurrent(review, market)
  const quote = useDepositQuote(validReview ? review.swapUnits : undefined)
  const owner = account?.address.toString()
  const [watch, setWatch] = useState<string | null>(null)
  const positions = useQuery({
    queryKey: ['orca-owned', owner],
    enabled: !!owner && owner === watch && onScreen,
    queryFn: () => readPositions(connection, connection, owner!),
    staleTime: 90_000,
    gcTime: 0,
    retry: false,
    refetchInterval: 60_000,
  })
  function open(url: string) {
    void Linking.openURL(url).catch(() => Alert.alert('Unable to open Orca', 'Check your browser and try again.'))
  }

  return (
    <ScrollView style={a.screen} contentContainerStyle={a.scroll} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Liquidity on Orca', headerBackTitle: 'Back' }} />
      <AppModeToggle />
      <View style={ui.panel}>
        <View style={a.row}>
          <Text style={ui.section}>SOL / USDC · 0.04%</Text>
          {pool.isFetching ? (
            <ActivityIndicator color={c.primary} />
          ) : (
            <Pressable accessibilityRole="button" onPress={() => void pool.refetch()}>
              <Text style={ui.link}>Refresh</Text>
            </Pressable>
          )}
        </View>
        {market ? (
          <>
            <Text style={ui.note}>1 SOL ≈ {money(market.price)} · Updates every 30s</Text>
            {isAdvanced && (
              <Text selectable style={a.label}>
                Whirlpool · Slot {market.slot} · Tick spacing {market.tickSpacing}
                {'\n'}
                {SOL_USDC_WHIRLPOOL}
              </Text>
            )}
          </>
        ) : (
          <Text style={ui.note}>
            {pool.isFetching
              ? 'Reading the pool on Solana…'
              : pool.isError || pool.isPaused
                ? 'Could not read the pool. Check your connection and refresh.'
                : 'Price expired. Refresh to set a new range.'}
          </Text>
        )}
        <Text style={a.eyebrow}>Try an amount</Text>
        <View style={[a.row, styles.input]}>
          <TextInput
            accessibilityLabel="Amount in USDC"
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={(value) => {
              setAmount(value)
              setReview(null)
            }}
            selectTextOnFocus
            style={styles.amount}
          />
          <Text style={ui.number}>USDC</Text>
        </View>
        {budget === null && (
          <Text style={a.textDanger}>
            Enter at least 1 USDC. Use up to 9 digits and 6 decimal places, without thousands separators.
          </Text>
        )}
        <Text style={a.eyebrow}>Price range</Text>
        <View style={styles.choices}>
          {(
            [
              ['standard', '–20 / +25%'],
              ['narrow', '±5%'],
              ['custom', 'Custom'],
            ] as const
          ).map(([type, label]) => (
            <Pressable
              key={type}
              accessibilityRole="button"
              accessibilityState={{ selected: choice === type }}
              style={[styles.choice, choice === type && { backgroundColor: c.primary }]}
              onPress={() => {
                setChoice(type)
                setReview(null)
              }}
            >
              <Text style={[ui.number, choice === type && { color: c.onPrimary }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        {choice === 'custom' && (
          <View style={styles.choices}>
            <TextInput
              accessibilityLabel="Minimum USDC per SOL"
              placeholder="Min price"
              placeholderTextColor={c.muted}
              keyboardType="decimal-pad"
              style={[styles.input, styles.amount, a.text]}
              value={floor}
              onChangeText={(v) => {
                setFloor(v)
                setReview(null)
              }}
            />
            <TextInput
              accessibilityLabel="Maximum USDC per SOL"
              placeholder="Max price"
              placeholderTextColor={c.muted}
              keyboardType="decimal-pad"
              style={[styles.input, styles.amount, a.text]}
              value={ceiling}
              onChangeText={(v) => {
                setCeiling(v)
                setReview(null)
              }}
            />
          </View>
        )}
        {market && !range && (
          <Text style={a.textDanger}>Use positive bounds around the current price, up to six decimals.</Text>
        )}
        {market && budget && range && !plan && (
          <Text style={a.textDanger}>Adjust the amount or range to fund both sides.</Text>
        )}
        {plan && !review && (
          <>
            <Text style={ui.note}>
              Range · {formatAmount(plan.bounds.lower, 6)} – {formatAmount(plan.bounds.upper, 6)} USDC per SOL
            </Text>
            <Pressable
              accessibilityRole="button"
              style={styles.action}
              disabled={pool.isFetching}
              onPress={() => setReview(plan)}
            >
              <Text style={styles.actionText}>Prepare deposit</Text>
            </Pressable>
            <Text style={a.label}>
              Jupiter quotes the conversion. You review and approve the actual deposit on Orca.
            </Text>
          </>
        )}
        {review &&
          (validReview ? (
            <>
              <Text style={ui.section}>Review deposit · valid for 60s from pool read</Text>
              <Text style={ui.note}>
                Copy the range in USDC per SOL. Enable Autoswap and enter the whole amount in the USDC field only.
              </Text>
              <Text selectable style={a.value}>
                Min {review.bounds.lower.toFixed(6)} · Max {review.bounds.upper.toFixed(6)}
              </Text>
              <Text selectable style={a.value}>
                Total {review.budget} USDC
              </Text>
              <Text style={ui.note}>
                Approximately {money(review.swapUsdc)} converts to SOL and {money(review.keepUsdc)} stays in USDC.
              </Text>
              {quote.isFetching ? (
                <Text style={a.label}>Checking Jupiter…</Text>
              ) : quote.data && !quote.isStale && !quote.isError ? (
                <Text style={a.label}>
                  Jupiter reference · {formatAmount(quote.data.sol, 8)} SOL. Orca will requote.
                </Text>
              ) : (
                <Pressable onPress={() => void quote.refetch()}>
                  <Text style={ui.link}>Refresh Jupiter reference</Text>
                </Pressable>
              )}
              <Text style={ui.note}>
                Verify the range, route and costs at www.orca.so. Keep SOL for network and account costs. Cancel if you
                see a security warning.
              </Text>
              <Pressable
                accessibilityRole="link"
                style={styles.action}
                onPress={() => {
                  if (planCurrent(review, market)) open(ORCA_POOL_URL)
                  else {
                    setReview(null)
                    void pool.refetch()
                  }
                }}
              >
                <Text style={styles.actionText}>Continue to Orca</Text>
              </Pressable>
              <Pressable onPress={() => setReview(null)}>
                <Text style={ui.link}>Back to estimate</Text>
              </Pressable>
            </>
          ) : (
            <Pressable
              onPress={() => {
                setReview(null)
                void pool.refetch()
              }}
            >
              <Text style={ui.link}>Plan unavailable · Refresh</Text>
            </Pressable>
          ))}
      </View>
      {market && range && budget !== null && (
        <Scenario range={range} market={market} budget={budget} move={move} onMove={setMove} />
      )}
      {owner && (
        <View style={ui.panel}>
          <Text style={ui.section}>Orca positions</Text>
          <Text style={a.label}>
            Individual positions for this pool only. Reads public accounts every minute while this screen is active.
          </Text>
          {owner === watch && (
            <>
              {positions.isPending && !positions.isPaused ? (
                <Text style={ui.note}>Reading positions…</Text>
              ) : positions.isError || positions.isPaused || positions.isStale ? (
                <Text style={a.textDanger}>Could not verify positions.</Text>
              ) : (
                <>
                  {positions.data?.positions
                    .filter((p) => p.liquidity > 0n)
                    .map((p) => {
                      const v = market && positionEstimate(p, market)
                      return (
                        <Text key={p.address} style={a.text}>
                          {v
                            ? money(v.value) + ' · ' + (v.inRange ? 'In range' : 'Out of range') + ' · Excludes fees'
                            : 'Waiting for pool price'}
                        </Text>
                      )
                    })}
                  {!positions.data?.positions.some((p) => p.liquidity > 0n) && (
                    <Text style={ui.note}>No active positions found in the accounts checked.</Text>
                  )}
                  {positions.data?.partial && <Text style={ui.note}>Partial result · First 30 candidates only.</Text>}
                </>
              )}
              <Pressable onPress={() => open(ORCA_PORTFOLIO_URL)}>
                <Text style={ui.link}>View portfolio on Orca</Text>
              </Pressable>
            </>
          )}
          <Pressable onPress={() => setWatch(owner === watch ? null : owner)}>
            <Text style={ui.link}>{owner === watch ? 'Stop monitoring' : 'Find positions'}</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  )
}

function Scenario({
  range,
  market,
  budget,
  move,
  onMove,
}: {
  range: PriceBand
  market: Awaited<ReturnType<typeof readWhirlpool>>
  budget: number
  move: number
  onMove: (value: number) => void
}) {
  const { isAdvanced } = useAppMode()
  const price = market.price * (1 + move / 100)
  const { initial, position, hold, inRange } = previewLiquidity(budget, market.price, range, price)
  const solShare = (position.sol * price) / position.value
  return (
    <>
      <View style={ui.panel}>
        <Text style={a.eyebrow}>Starting mix</Text>
        <Text style={a.text}>
          You’d start with {formatAmount(initial.sol, 6)} SOL and {money(initial.usdc)} after converting about{' '}
          {money(initial.sol * market.price)} to SOL.
        </Text>
        <Text style={ui.note}>
          Selected range · {formatAmount(range.lower, 2)} to {money(range.upper)} per SOL
        </Text>
      </View>
      <View style={ui.panel}>
        <Text style={ui.section}>What if SOL moves?</Text>
        <View style={styles.choices}>
          {moves.map((change) => {
            const active = change === move
            return (
              <Pressable
                key={change}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => onMove(change)}
                style={[styles.choice, active && { backgroundColor: c.primary }]}
              >
                <Text style={[ui.number, active && { color: c.onPrimary }]}>
                  {change === 0 ? 'Now' : `${change > 0 ? '+' : ''}${change}%`}
                </Text>
              </Pressable>
            )
          })}
        </View>
        <Text style={ui.note}>At {money(price)} per SOL</Text>
        <View style={styles.bar}>
          <View style={{ width: `${100 * solShare}%`, backgroundColor: c.primary }} />
        </View>
        <View style={[a.row, styles.wrap]}>
          <Text style={[ui.number, { color: c.primary }]}>{formatAmount(position.sol, 6)} SOL</Text>
          <Text style={[ui.number, { color: c.cyan }]}>{money(position.usdc)}</Text>
        </View>
        <Text style={[ui.note, { color: inRange ? c.success : c.warning }]}>
          {inRange ? 'In range · Eligible for swap fees' : 'Out of range · No swap fees until SOL returns to the range'}
        </Text>
        <View style={[a.row, styles.wrap, styles.divider]}>
          <Text style={a.text}>Value in pool</Text>
          <Text style={ui.number}>{money(position.value)}</Text>
        </View>
        <View style={[a.row, styles.wrap]}>
          <Text style={ui.note}>Holding the starting mix</Text>
          <Text style={ui.number}>{money(hold)}</Text>
        </View>
        {isAdvanced && (
          <Text style={ui.note}>Impermanent loss vs. holding · {money(Math.max(0, hold - position.value))}</Text>
        )}
      </View>
      <Text style={ui.note}>
        Estimates exclude fees, rewards, slippage and network costs. Your position can lose value.
      </Text>
    </>
  )
}

const styles = StyleSheet.create({
  action: { alignItems: 'center', backgroundColor: c.primary, padding: 15, borderRadius: 14 },
  actionText: { fontSize: 16, color: c.onPrimary, fontWeight: '700' },
  input: { backgroundColor: c.cardRaised, borderRadius: 14, paddingHorizontal: 14 },
  amount: { color: c.ink, fontWeight: '600', fontSize: 24, flex: 1, minWidth: 0, paddingVertical: 12 },
  choices: { flexDirection: 'row', gap: 5, flexWrap: 'wrap' },
  choice: {
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 4,
    borderRadius: 12,
    backgroundColor: c.cardRaised,
  },
  bar: { height: 9, flexDirection: 'row', borderRadius: 5, overflow: 'hidden', backgroundColor: c.cyan },
  wrap: { flexWrap: 'wrap', gap: 6 },
  divider: { borderTopWidth: 1, borderTopColor: c.border, paddingTop: 14 },
})
