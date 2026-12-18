import { readFileSync, writeFileSync } from 'node:fs'
import { loadProjectEnv } from '@expo/env'
import { checkBundle, integrity, policy, scriptPath } from './web-policy.mjs'

loadProjectEnv(process.cwd(), { mode: 'production', silent: true })
const file = 'dist/index.html'
const html = readFileSync(file, 'utf8')
const path = scriptPath(html)
const code = readFileSync('dist' + path)
checkBundle(code.toString())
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
console.log('Web de solo lectura · ' + digest)
