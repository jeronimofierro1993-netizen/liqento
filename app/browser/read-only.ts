import { Connection, PublicKey } from '@solana/web3.js'

export const rpcEndpoint = process.env.EXPO_PUBLIC_RPC_URL || 'https://solana-rpc.publicnode.com'
export const rpcHost = new URL(rpcEndpoint).host

// Reject the entire paste before any truncation. Never turn the prefix of a secret into a query.
export function publicAddress(value: string) {
  const text = value.trim()
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return null
  try {
    return new PublicKey(text).toBase58() === text ? text : null
  } catch {
    return null
  }
}

export function isReadRequest(body: unknown) {
  if (typeof body !== 'string') return false
  try {
    const msg = JSON.parse(body)
    if (msg?.jsonrpc !== '2.0' || !Array.isArray(msg.params) || msg.params.length !== 2) return false
    const [target, config] = msg.params
    if (config?.commitment !== 'confirmed' || config.encoding !== 'base64') return false
    const valid = (key: unknown) => typeof key === 'string' && key === publicAddress(key)
    if (msg.method === 'getAccountInfo') return valid(target)
    return (
      msg.method === 'getMultipleAccounts' &&
      Array.isArray(target) &&
      target.length > 0 &&
      target.length <= 10 &&
      target.every(valid)
    )
  } catch {
    return false
  }
}

// Limit callers at compile time and check the actual JSON-RPC envelope before sending it.
export function readOnlyConnection(
  signal?: AbortSignal,
): Pick<Connection, 'getAccountInfoAndContext' | 'getMultipleAccountsInfo'> {
  return connectionFor(isReadRequest, signal)
}

function connectionFor(allow: (body: unknown) => boolean, signal?: AbortSignal) {
  const endpoint = new URL(rpcEndpoint)
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.hash)
    throw Error('Se requiere una URL RPC pública con HTTPS')
  return new Connection(rpcEndpoint, {
    commitment: 'confirmed',
    disableRetryOnRateLimit: true,
    fetch: async (input, init) => {
      if (input !== rpcEndpoint || init?.method !== 'POST' || !allow(init.body))
        throw Error('Consulta RPC no permitida')
      const controller = new AbortController()
      const stop = () => controller.abort()
      if (signal?.aborted) stop()
      signal?.addEventListener('abort', stop, { once: true })
      const timer = setTimeout(stop, 10000)
      try {
        return await fetch(input, {
          ...init,
          signal: controller.signal,
          credentials: 'omit',
          cache: 'no-store',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
        })
      } finally {
        clearTimeout(timer)
        signal?.removeEventListener('abort', stop)
      }
    },
  })
}

// Isolated from the general balance reader. Never broadcast, request signatures or accept signed bytes.
export function isSimulationRequest(body: unknown) {
  if (isReadRequest(body)) return true
  if (typeof body !== 'string' || body.length > 4500) return false
  try {
    const msg = JSON.parse(body)
    if (msg?.jsonrpc !== '2.0' || !Array.isArray(msg.params)) return false
    const [first, config] = msg.params
    const slot = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0
    if (msg.method === 'getGenesisHash') return msg.params.length === 0
    if (msg.method === 'getLatestBlockhash')
      return msg.params.length === 1 && first?.commitment === 'confirmed' && slot(first.minContextSlot)
    if (
      msg.params.length !== 2 ||
      config?.commitment !== 'confirmed' ||
      typeof first !== 'string' ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(first)
    )
      return false
    if (msg.method === 'getFeeForMessage') return first.length < 1700
    if (
      msg.method !== 'simulateTransaction' ||
      config.encoding !== 'base64' ||
      config.sigVerify !== false ||
      config.replaceRecentBlockhash !== false ||
      !slot(config.minContextSlot) ||
      config.accounts?.encoding !== 'base64' ||
      !Array.isArray(config.accounts.addresses) ||
      config.accounts.addresses.length !== 8 ||
      !config.accounts.addresses.every((s: unknown) => typeof s === 'string' && s === publicAddress(s))
    )
      return false
    const bytes = atob(first)
    // One wallet signature and one position-mint signature, both empty in a simulation.
    return (
      bytes.length > 129 &&
      bytes.length <= 1232 &&
      bytes.charCodeAt(0) === 2 &&
      bytes.slice(1, 129) === '\0'.repeat(128) &&
      bytes.charCodeAt(129) === 128
    )
  } catch {
    return false
  }
}

export function simulationConnection(signal?: AbortSignal): import('../lib/orca-deposit').SimulationReader {
  return connectionFor(isSimulationRequest, signal)
}
