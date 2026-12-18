import type { SolanaCluster } from '@wallet-ui/react-native-web3js'

export class AppConfig {
  static name = 'LIQENTO'
  static tagline = 'Onchain finance, without the complexity.'
  // Our own backend. It holds the CoinGecko API key, the app never sees it.
  static apiUrl = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '')
  static network: SolanaCluster = {
    id: 'solana:mainnet',
    label: 'Mainnet',
    // `||`, not `??`: CI sets the variable to an empty string when it is not configured.
    url: process.env.EXPO_PUBLIC_RPC_URL || 'https://api.mainnet-beta.solana.com',
  }
  static jupiterUrl = 'https://api.jup.ag/swap/v1'
  static slippageBps = 50

  static explorerTxUrl(signature: string) {
    return `https://solscan.io/tx/${signature}`
  }
}
