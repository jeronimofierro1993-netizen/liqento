// Use only on the team's hostname, against the hash printed for the approved web build.
import { checkBundle, httpsOrigin, integrity, scriptPath } from './web-policy.mjs'
const [hostname, expected] = process.argv.slice(2)
if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(hostname ?? '') || !/^sha384-[A-Za-z0-9+/]{64}$/.test(expected ?? ''))
  throw Error('Uso: npm run verify:domain -- app.example.com sha384-…')
const origin = httpsOrigin('https://' + hostname)
async function load(path, mime) {
  const res = await fetch(origin + path, {
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  if (res.status !== 200 || !mime.test(res.headers.get('content-type') || ''))
    throw Error('Respuesta inesperada en ' + path)
  return res
}
const html = await (await load('/', /^text\/html/i)).text()
const path = scriptPath(html)
if (
  !html.includes('integrity="' + expected + '"') ||
  !html.includes('http-equiv="Content-Security-Policy"') ||
  !html.includes("script-src 'self'") ||
  !html.includes("form-action 'none'")
)
  throw Error('Falta una protección o el HTML pertenece a otra versión.')
const bytes = Buffer.from(await (await load(path, /javascript/i)).arrayBuffer())
if (integrity(bytes) !== expected) throw Error('El script publicado no coincide con la versión aprobada.')
checkBundle(bytes.toString())
console.log(origin + ' · HTTPS, HTML y huella de JavaScript verificados. Revisar la reputación por separado.')
