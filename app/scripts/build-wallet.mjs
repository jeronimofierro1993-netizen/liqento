import { execFileSync } from 'node:child_process'
import { httpsOrigin } from './web-policy.mjs'
const origin = process.argv[2]
if (!origin || httpsOrigin(origin) !== origin || new URL(origin).hostname.endsWith('.chatgpt.site')) {
  throw Error('Indicá el origen HTTPS propio verificado. La vista pública de prueba sigue sin firma.')
}
const env = { ...process.env, EXPO_PUBLIC_LIQENTO_SIGNING_ORIGIN: origin }
for (const args of [
  ['node_modules/expo/bin/cli', 'export', '--platform', 'web', '--output-dir', 'dist-wallet', '--max-workers', '2'],
  ['scripts/protect-web.mjs', '--wallet'],
]) {
  execFileSync(process.execPath, args, { stdio: 'inherit', env })
}
