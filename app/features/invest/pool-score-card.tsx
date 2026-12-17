import { StyleSheet, Text, View } from 'react-native'
import { useAppMode } from '@/components/app-mode'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { appStyles, colors } from '@/constants/app-styles'
import { Pool } from '@/lib/api'
import { formatUsd } from '@/lib/tokens'
import { ellipsify } from '@/utils/ellipsify'

const DEX_NAMES: Record<string, string> = {
  meteora: 'Meteora',
  orca: 'Orca',
  raydium: 'Raydium',
  'raydium-clmm': 'Raydium',
}

export function dexName(dex: string | null) {
  return dex ? (DEX_NAMES[dex] ?? dex) : 'Unknown'
}

export function scoreColor(score: number) {
  return score >= 75 ? colors.success : score >= 50 ? colors.warning : colors.danger
}

/** "Why this pool": the score and the CoinGecko data behind it. */
export function PoolScoreCard({ pool }: { pool: Pool }) {
  const { isAdvanced } = useAppMode()

  return (
    <View style={appStyles.card}>
      <View style={appStyles.row}>
        <View style={{ flex: 1 }}>
          <Text style={appStyles.eyebrow}>Reference market</Text>
          <Text style={appStyles.title}>
            {pool.name} on {dexName(pool.dex)}
          </Text>
        </View>
        <View style={[styles.badge, { backgroundColor: scoreColor(pool.score) }]}>
          <Text style={styles.badgeScore}>{pool.score}</Text>
          <Text style={styles.badgeLabel}>/ 100</Text>
        </View>
      </View>

      <Text style={appStyles.label}>Jupiter may use a different route. Buying a token does not earn pool fees.</Text>
      <Text style={[appStyles.eyebrow, { marginTop: 8 }]}>Why this pool</Text>
      {pool.factors.map((factor) => (
        <View key={factor.id} style={appStyles.stack}>
          <View style={appStyles.row}>
            <Text style={appStyles.text}>{factor.label}</Text>
            <Text style={appStyles.label}>{factor.detail}</Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { backgroundColor: scoreColor(factor.value), width: `${factor.value}%` }]} />
          </View>
        </View>
      ))}

      {isAdvanced ? (
        <View style={[appStyles.stack, styles.advanced]}>
          <Detail label="Pool address" value={ellipsify(pool.address, 6)} />
          <Detail label="Liquidity" value={formatUsd(pool.liquidityUsd)} />
          <Detail label="24h volume" value={formatUsd(pool.volume24hUsd)} />
          <Detail label="Fee tier" value={pool.feePct != null ? `${pool.feePct}%` : 'Not reported'} />
          <Detail
            label="Estimated fee APR"
            value={pool.aprPct != null ? `${pool.aprPct.toFixed(1)}%` : 'Not available'}
          />
        </View>
      ) : null}

      <CoinGeckoAttribution />
    </View>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={appStyles.row}>
      <Text style={appStyles.label}>{label}</Text>
      <Text style={appStyles.value}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  advanced: {
    borderColor: colors.border,
    borderTopWidth: 1,
    paddingTop: 8,
  },
  badge: {
    alignItems: 'center',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  badgeLabel: {
    color: colors.onPrimary,
    fontSize: 11,
  },
  badgeScore: {
    color: colors.onPrimary,
    fontSize: 22,
    fontWeight: 'bold',
  },
  fill: {
    borderRadius: 3,
    height: 6,
  },
  track: {
    backgroundColor: colors.border,
    borderRadius: 3,
    height: 6,
  },
})
