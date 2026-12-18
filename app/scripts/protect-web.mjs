import { readFileSync, writeFileSync } from 'node:fs'
import { loadProjectEnv } from '@expo/env'
import { checkBundle, integrity, policy, scriptPath } from './web-policy.mjs'

loadProjectEnv(process.cwd(), { mode: 'production', silent: true })
const wallet = process.argv[2] === '--wallet'
const directory = wallet ? 'dist-wallet' : 'dist'
const file = directory + '/index.html'
const html = readFileSync(file, 'utf8')
const path = scriptPath(html)
const code = readFileSync(directory + path)
if (wallet) {
  const origin = process.env.EXPO_PUBLIC_LIQENTO_SIGNING_ORIGIN
  const source = code.toString()
  if (
    !origin ||
    new URL(origin).protocol !== 'https:' ||
    new URL(origin).origin !== origin ||
    ![origin, 'solana:signTransaction', 'standard:connect'].every((marker) => source.includes(marker)) ||
    ['eth_requestAccounts', 'buildSwapTransaction', 'swapTransaction'].some((marker) => source.includes(marker))
  )
    throw Error('Firma web inesperada o sin origen revisado.')
} else checkBundle(code.toString())
const digest = integrity(code)
if (!html.includes('<head>') || html.includes('Content-Security-Policy')) throw Error('Revisá la plantilla de Expo.')
const headers = [
  '<meta http-equiv="Content-Security-Policy" content="' + policy(process.env) + '">',
  '<meta name="referrer" content="no-referrer">',
].join('\n')
writeFileSync(
  file,
  html
    .replace('<head>', '<head>\n' + headers)
    .replace('lang="en"', 'lang="es"')
    .replace('src="' + path + '"', 'src="' + path + '" integrity="' + digest + '"'),
)
console.log((wallet ? 'Web con firma · ' : 'Web de solo lectura · ') + digest)
