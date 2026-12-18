import { createHash } from 'node:crypto'

export function httpsOrigin(raw) {
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.username || url.password || !/^[a-z0-9.-]+(:[0-9]+)?$/i.test(url.host))
    throw Error('Usá un origen HTTPS explícito, sin credenciales ni comodines.')
  return url.origin
}

export function policy(env) {
  const rpc = httpsOrigin(env.EXPO_PUBLIC_RPC_URL || 'https://solana-rpc.publicnode.com')
  const api = httpsOrigin(env.EXPO_PUBLIC_API_URL || 'https://api.coingecko.com')
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    'connect-src ' + [rpc, api, 'https://api.jup.ag'].join(' '),
  ].join('; ')
}

// A regression check for the exported entry point. It does not replace review of the source.
export function checkBundle(code) {
  const forbidden = [
    'standard:connect',
    'wallet-standard:',
    'eth_requestAccounts',
    'solana:sign',
    'signAndSendTransactions',
    'buildSwapTransaction',
    'swapTransaction',
    'Conectar billetera',
  ]
  for (const marker of forbidden) {
    if (code.includes(marker)) throw Error('Revisá el paquete web. Se encontró ' + marker)
  }
}

export function integrity(bytes) {
  return 'sha384-' + createHash('sha384').update(bytes).digest('base64')
}

export function scriptPath(html) {
  const tags = html.match(/<script\b[^>]*>/gi) ?? []
  const path = tags.length === 1 && tags[0].match(/\bsrc="(\/_expo\/static\/js\/web\/[\w-]+\.js)"/)?.[1]
  if (!path) throw Error('Se esperaba un único script local de Expo.')
  return path
}
