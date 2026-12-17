import { Link } from 'expo-router'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { AppHeader } from '@/components/app-header'
import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { Heading, Orbit, ui } from '@/components/discovery'
import { appStyles as a, colors as c } from '@/constants/app-styles'
import { dexName, scoreColor } from '@/features/invest/pool-score-card'
import { TokenizedAssetRow } from '@/features/invest/tokenized-asset-row'
import { useStrategy, useTokenizedAssets } from '@/lib/api'
import { formatError } from '@/utils/format-error'

export default function InvestHomeScreen() {
  const stocks = useTokenizedAssets()
  return (
    <SafeAreaView edges={['top']} style={a.screen}>
      <ScrollView contentContainerStyle={a.scroll}>
        <AppHeader />
        <Heading title="Invest" note="What would you like to hold?" />
        <Strategy id="digital-dollar" title="Digital dollars" detail="Buy digital dollars with SOL" />
        <Strategy id="crypto-income" title="Crypto" detail="Buy SOL with digital dollars" />
        <Link asChild href="/liquidity">
          <Pressable accessibilityRole="link" android_ripple={{ color: c.cardRaised }} style={ui.panel}>
            <View style={a.row}>
              <Text style={ui.section}>Preview liquidity</Text>
              <Text style={{ color: c.primary, fontSize: 22 }}>→</Text>
            </View>
            <Text style={ui.note}>See how a SOL / USDC position on Orca changes as SOL moves. No deposit needed.</Text>
          </Pressable>
        </Link>
        <View style={a.row}>
          <Text style={ui.section}>Tokenized stocks</Text>
          <Link href="/markets" style={ui.link}>
            View all →
          </Link>
        </View>
        <View>
          {stocks.isLoading && <ActivityIndicator color={c.primary} />}
          {stocks.error ? <Text style={a.textDanger}>{formatError(stocks.error)}</Text> : null}
          {stocks.data?.length === 0 && <Text style={ui.note}>No stocks available right now.</Text>}
          {stocks.data?.slice(0, 3).map((asset) => (
            <TokenizedAssetRow asset={asset} key={asset.id} />
          ))}
        </View>
        <CoinGeckoAttribution />
      </ScrollView>
    </SafeAreaView>
  )
}

function Strategy({ id, title, detail }: { id: string; title: string; detail: string }) {
  const query = useStrategy(id)
  const pool = query.data?.pools[0]
  const dollar = id === 'digital-dollar'
  const color = dollar ? c.cyan : '#C598FF'
  return (
    <Link asChild href={{ pathname: '/invest/[id]', params: { id } }}>
      <Pressable
        accessibilityRole="link"
        android_ripple={{ color: c.cardRaised }}
        style={[ui.panel, { backgroundColor: dollar ? '#071D24' : '#1B102B' }]}
      >
        <Orbit color={dollar ? c.cyan : c.purple} />
        <View style={{ paddingRight: 52, gap: 6 }}>
          <Text style={[ui.section, { color, fontSize: 24 }]}>{title}</Text>
          <Text style={a.text}>{detail}</Text>
        </View>
        <Text style={{ position: 'absolute', right: 20, top: 14, color: c.ink, fontSize: 25 }}>→</Text>
        {query.error ? <Text style={a.textDanger}>{formatError(query.error)}</Text> : null}
        {query.isLoading && <ActivityIndicator color={color} />}
        {query.data && !pool && <Text style={ui.note}>No pool available</Text>}
        {pool && (
          <View style={[a.row, { gap: 6, flexWrap: 'wrap' }]}>
            <Text style={[ui.note, { flexShrink: 1 }]}>
              {pool.name} · {dexName(pool.dex)}
            </Text>
            <Text
              style={{
                fontWeight: '600',
                color: scoreColor(pool.score),
                backgroundColor: c.background,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 14,
                fontSize: 12,
              }}
            >
              Pool score {pool.score}/100
            </Text>
          </View>
        )}
      </Pressable>
    </Link>
  )
}
