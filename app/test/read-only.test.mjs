import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PublicKey } from '@solana/web3.js'
import { publicAddress, isReadRequest, readOnlyConnection, rpcEndpoint } from '../browser/read-only.ts'
import { checkBundle, policy, scriptPath, integrity } from '../scripts/web-policy.mjs'

const key = 'So11111111111111111111111111111111111111112'
const cfg = { commitment: 'confirmed', encoding: 'base64' }
const request = (method, target, config = cfg) =>
  JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [target, config] })

test('addresses must round-trip as 32 bytes, including leading zeros', () => {
  assert.equal(publicAddress('  ' + key + '\n'), key)
  assert.equal(publicAddress('1'.repeat(32)), '1'.repeat(32))
  assert.equal(publicAddress('1'.repeat(33)), null)
  assert.equal(publicAddress('z'.repeat(44)), null)
})

test('rejects long pastes intact, multiple words, binary exports, payment URIs and EVM addresses', () => {
  for (const value of [
    '',
    key + key,
    key + '\n' + key,
    'example '.repeat(12),
    '[1,2,3]',
    'solana:' + key,
    '0x' + '2'.repeat(40),
    'a'.repeat(64),
    key + '0',
    'https://example.com/' + key,
  ]) {
    assert.equal(publicAddress(value), null)
  }
})

test('allows only the two account reads, with batches capped at ten', () => {
  assert.ok(isReadRequest(request('getAccountInfo', key)))
  assert.ok(isReadRequest(request('getMultipleAccounts', Array(10).fill(key))))
  for (const body of [
    undefined,
    '{}',
    '{',
    'null',
    '[' + request('getAccountInfo', key) + ']',
    request('getBalance', key),
    request('sendTransaction', key),
    request('signMessage', key),
    request('getAccountInfo', key, { ...cfg, commitment: 'processed' }),
    request('getAccountInfo', key, null),
    request('getAccountInfo', [key]),
    request('getMultipleAccounts', key),
    request('getMultipleAccounts', []),
    request('getMultipleAccounts', Array(11).fill(key)),
    request('getMultipleAccounts', [key, 'invalid']),
  ])
    assert.equal(isReadRequest(body), false)
})

test('real SDK reads omit credentials, reject redirects, and keep the address out of the URL', async (t) => {
  const methods = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, rpcEndpoint)
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.referrerPolicy, 'no-referrer')
    const { id, method } = JSON.parse(init.body)
    methods.push(method)
    const value = method === 'getAccountInfo' ? null : [null]
    return Response.json({ jsonrpc: '2.0', id, result: { context: { slot: 42 }, value } })
  })
  const reader = readOnlyConnection()
  const account = new PublicKey(key)
  assert.equal((await reader.getAccountInfoAndContext(account)).value, null)
  assert.deepEqual(await reader.getMultipleAccountsInfo([account]), [null])
  await assert.rejects(reader.getMultipleAccountsInfo(Array(11).fill(account)), /no permitida/)
  assert.deepEqual(methods, ['getAccountInfo', 'getMultipleAccounts'])
})

test('closing the portfolio cancels an unfinished read', async (t) => {
  const controller = new AbortController()
  t.mock.method(
    globalThis,
    'fetch',
    (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(Error('aborted')), { once: true })
        controller.abort()
      }),
  )
  await assert.rejects(readOnlyConnection(controller.signal).getMultipleAccountsInfo([new PublicKey(key)]), /aborted/)
})

test('policy limits scripts to this site and rejects insecure or wildcard service origins', () => {
  const csp = policy({})
  assert.match(csp, /script-src 'self';/)
  assert.match(csp, /form-action 'none'/)
  assert.match(csp, /https:\/\/solana-rpc.publicnode.com/)
  assert.doesNotMatch(csp, /unsafe-eval/)
  for (const url of ['http://example.com', 'https://*.example.com', 'https://user@example.com', 'data:text/plain,bad'])
    assert.throws(() => policy({ EXPO_PUBLIC_RPC_URL: url }))
})

test('bundle guard detects extension integration, swap builder or unexpected scripts', () => {
  const tag = '<script src="/_expo/static/js/web/index-test.js" defer></script>'
  assert.equal(scriptPath(tag), '/_expo/static/js/web/index-test.js')
  assert.throws(() => scriptPath(tag + '<script src="https://example.org"></script>'))
  for (const marker of [
    'standard:connect',
    'wallet-standard:register-wallet',
    'buildSwapTransaction',
    'eth_requestAccounts',
  ])
    assert.throws(() => checkBundle(marker))
  assert.notEqual(integrity('abc'), integrity('abcd'))
})
