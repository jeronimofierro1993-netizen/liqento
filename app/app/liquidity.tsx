import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { Stack } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { AppModeToggle, useAppMode } from '@/components/app-mode'
import { ui } from '@/components/discovery'
import { appStyles as a, colors as c } from '@/constants/app-styles'
import { pilotRange, previewBudget, previewLiquidity } from '@/lib/liquidity'
import { readWhirlpool, SOL_USDC_WHIRLPOOL } from '@/lib/orca-pool'
import { formatAmount, SOL, USDC } from '@/lib/tokens'

const moves = [-30, -10, 0, 10, 40]
const money = (value: number) => `${formatAmount(value, 2)} USDC`

export default function LiquidityScreen() {
  const { connection } = useMobileWallet()
  const { isAdvanced } = useAppMode()
  const [amount, setAmount] = useState('100')
  const [move, setMove] = useState(-10)
  const pool = useQuery({
    queryKey: ['orca-preview', SOL_USDC_WHIRLPOOL],
    queryFn: () => readWhirlpool(connection, SOL_USDC_WHIRLPOOL, SOL, USDC),
    // Keep one reference price while comparing scenarios. Refresh explicitly after two minutes.
    staleTime: 120_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  const budget = previewBudget(amount)
  const market = pool.isError || pool.isStale || pool.isFetching || pool.isPaused ? undefined : pool.data

  return (
    <ScrollView style={a.screen} contentContainerStyle={a.scroll} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Liquidity preview', headerBackTitle: 'Back' }} />
      <AppModeToggle />
      <View style={ui.panel}>
        <View style={a.row}>
          <Text style={ui.section}>SOL / USDC · Orca</Text>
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
            <Text style={ui.note}>
              1 SOL ≈ {money(market.price)} · Read at {new Date(pool.dataUpdatedAt).toLocaleTimeString()}
            </Text>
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
            onChangeText={setAmount}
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
        <Text style={a.label}>Simulation only. No deposit or signature.</Text>
      </View>
      {market && budget !== null && <Scenario market={market} budget={budget} move={move} onMove={setMove} />}
    </ScrollView>
  )
}

function Scenario({
  market,
  budget,
  move,
  onMove,
}: {
  market: Awaited<ReturnType<typeof readWhirlpool>>
  budget: number
  move: number
  onMove: (value: number) => void
}) {
  const { isAdvanced } = useAppMode()
  const range = pilotRange(market)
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
          Example range · {formatAmount(range.lower, 2)} to {money(range.upper)} per SOL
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
