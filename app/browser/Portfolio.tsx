import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Asset, balances, date, format, money, short, sol, usdc } from './data'
import { publicAddress, rpcHost, readOnlyConnection } from './read-only'
import { useOrca } from './use-orca'
import { ORCA_PORTFOLIO_URL, positionEstimate, verifiedPositions } from '../lib/orca-pool'
import type { PlanMarket } from '../lib/liquidity'
import { Coin, Icon, Modal } from './ui'
import type { SavedRange } from './rules'

export type View = { kind: 'example' } | { kind: 'address'; address: string }
const example: Record<string, number> = { SOL: 1.5, USDC: 250 }
const invalid =
  'Pegá una dirección pública de Solana completa. No uses direcciones 0x, claves ni frases de recuperación.'

export function WatchDialog({
  view,
  update,
  close,
}: {
  view: View | null
  update: (next: View | null) => void
  close: () => void
}) {
  const [address, setAddress] = useState('')
  const [error, setError] = useState('')
  function open(next: View | null) {
    update(next)
    close()
    if (next) location.hash = 'cartera'
  }
  function invalidInput() {
    setAddress('')
    setError(invalid)
  }
  return (
    <Modal title={view ? 'Consulta actual' : 'Consultar saldos'} close={close}>
      {view ? (
        <>
          <div className="quote-box">
            {view.kind === 'address' ? (
              <>
                <span>Solana · Solo lectura</span>
                <code>{view.address}</code>
              </>
            ) : (
              <span>Ejemplo con saldos ficticios</span>
            )}
          </div>
          <button className="primary" onClick={() => open(null)}>
            {view.kind === 'address' ? 'Quitar dirección' : 'Cerrar ejemplo'}
          </button>
        </>
      ) : (
        <>
          <div className="read-note">
            <Icon name="shield" size={21} />
            <div>
              <b>Solo lectura</b>
              <p>Sin conectar tu billetera ni firmar. Si ves una alerta de seguridad, cancelá la operación.</p>
            </div>
          </div>
          <form
            className="watch"
            onSubmit={(event) => {
              event.preventDefault()
              const valid = publicAddress(address)
              if (valid) open({ kind: 'address', address: valid })
              else invalidInput()
            }}
          >
            <label className="field">
              Dirección pública de Solana
              <input
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={!!error}
                aria-describedby="address-help"
                placeholder="Pegá solo la dirección pública"
                value={address}
                onPaste={(event) => {
                  event.preventDefault()
                  const valid = publicAddress(event.clipboardData.getData('text/plain'))
                  if (!valid) return invalidInput()
                  setAddress(valid)
                  setError('')
                }}
                onDrop={(event) => event.preventDefault()}
                onChange={(event) => {
                  const input = event.target.value
                  if (!/^[1-9A-HJ-NP-Za-km-z]{0,44}$/.test(input)) return invalidInput()
                  setAddress(input)
                  setError('')
                }}
              />
            </label>
            <small id="address-help">
              Nunca pegues claves privadas ni frases de recuperación. Al consultar, el nodo {rpcHost} recibe la
              dirección. LIQENTO la olvida al quitarla o recargar la página.
            </small>
            {error && (
              <span className="warning" role="alert">
                {error}
              </span>
            )}
            <button className="primary" disabled={!address}>
              Ver saldos
            </button>
          </form>
          <button className="link" onClick={() => open({ kind: 'example' })}>
            Ver un ejemplo sin dirección
          </button>
        </>
      )}
    </Modal>
  )
}

export function Portfolio({
  view,
  showDialog,
  assets,
  saved,
  remove,
  reopen,
  trade,
}: {
  view: View | null
  showDialog: () => void
  assets: Asset[]
  saved: SavedRange[]
  remove: (ts: number) => void
  reopen: (s: SavedRange) => void
  trade: (a: Asset) => void
}) {
  const address = view?.kind === 'address' ? view.address : undefined
  const demo = view?.kind === 'example'
  const holdings = useQuery({
    queryKey: ['balances', address],
    queryFn: ({ signal }) => balances(address!, signal),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    enabled: !!address,
    retry: false,
    gcTime: 0,
    staleTime: 30000,
  })
  const amounts = demo ? example : (holdings.data ?? {})
  const list = assets.filter((a) => amounts[a.symbol] > 0)
  const total = list.reduce((sum, a) => sum + amounts[a.symbol] * a.price, 0)
  const { market } = useOrca(saved.length > 0 || !!address)
  const mark = market?.price
  return (
    <div className="grid portfolio">
      <article className="panel holdings">
        <div className="row space">
          <h2>{demo ? 'Cartera de ejemplo' : 'Mis activos'}</h2>
          {address && (
            <button className="iconbtn" aria-label="Actualizar saldos" onClick={() => void holdings.refetch()}>
              <Icon name="refresh" />
            </button>
          )}
        </div>
        {!view ? (
          <div className="empty">
            <div className="big-icon">
              <Icon name="wallet" size={32} />
            </div>
            <h2>Consultá tus saldos</h2>
            <p>
              Usá tu dirección pública de Solana para ver tus activos en dólares. No hace falta conectar una billetera.
            </p>
            <button className="primary" onClick={showDialog}>
              Consultar saldos
            </button>
          </div>
        ) : (
          <>
            <button className="link" onClick={showDialog}>
              {address ? short(address) + ' · Solo lectura' : 'Saldos ficticios · Ver opciones'}
            </button>
            {address && holdings.isLoading ? (
              <p>Consultando Solana…</p>
            ) : address && holdings.isError ? (
              <p className="warning">No se pudieron leer los saldos. Reintentá con el botón de actualización.</p>
            ) : (
              <>
                <strong className="price">{money(total)}</strong>
                <small>
                  {demo
                    ? 'Ejemplo con 1,5 SOL y 250 USDC ficticios a precios de referencia.'
                    : 'Estimación de SOL y cuentas asociadas estándar de USDC, USDT y xStocks del catálogo.'}
                </small>
                {list.map((a) => (
                  <button key={a.id} className="pick" onClick={() => trade(a)}>
                    <Coin asset={a} />
                    <span>
                      <b>{a.name}</b>
                      <small>
                        {format(amounts[a.symbol], 8)} {a.symbol}
                      </small>
                    </span>
                    <b className="right">{money(amounts[a.symbol] * a.price)}</b>
                  </button>
                ))}
                {list.length === 0 && <p>No encontramos saldos de los activos compatibles.</p>}
              </>
            )}
            {address && (
              <a href={'https://solscan.io/account/' + address} target="_blank" rel="noreferrer" className="secondary">
                Ver actividad en Solscan
              </a>
            )}
            {address && <PoolPositions key={address} address={address} market={market} />}
          </>
        )}
      </article>
      <article className="panel holdings">
        <div className="row space">
          <h2>Simulaciones</h2>
          <a className="link" href="#liquidez">
            Nueva
          </a>
        </div>
        <small>Se guardan en este navegador, separadas de tus saldos reales.</small>
        {!saved.length && (
          <div className="empty">
            <div className="pair">
              <Coin asset={sol} size={48} />
              <Coin asset={usdc} size={48} />
            </div>
            <p>Guardá un escenario de SOL / USDC para seguir su rango desde acá.</p>
            <a className="secondary" href="#liquidez">
              Simular liquidez
            </a>
          </div>
        )}
        {saved.map((s) => (
          <div key={s.ts} className="saved-item">
            <div className="row space">
              <b>SOL / USDC · {format(s.budget)} USDC</b>
              <button aria-label="Borrar simulación" onClick={() => remove(s.ts)} className="iconbtn">
                <Icon name="trash" />
              </button>
            </div>
            <small>
              {date(s.ts)} · {s.manual ? 'Manual' : 'Orca'} · {s.move ?? -10} % · Rango {format(s.lower, 3)} –{' '}
              {format(s.upper, 3)}
            </small>
            {mark ? (
              <small className={mark >= s.lower && mark < s.upper ? 'up' : 'warning'}>
                Guardian · {mark >= s.lower && mark < s.upper ? 'En rango' : 'Fuera del rango'} a {format(mark, 4)} USDC
                según Orca
              </small>
            ) : (
              <small>Guardian · Esperando precio de Orca</small>
            )}
            <button className="link" onClick={() => reopen(s)}>
              Volver a simular
            </button>
          </div>
        ))}
      </article>
    </div>
  )
}

function PoolPositions({ address, market }: { address: string; market?: PlanMarket & { tick: number } }) {
  const [source, setSource] = useState<string | null>(null)
  const [keyInput, setKeyInput] = useState('')
  const [invalidKey, setInvalidKey] = useState(false)
  function editKey(text: string) {
    const value = text.trim()
    const invalid = !/^[1-9A-HJ-NP-Za-km-z]{0,44}$/.test(value)
    setKeyInput(invalid ? '' : value)
    setInvalidKey(invalid)
  }
  if (source !== null)
    return <PositionResults address={address} market={market} source={source} stop={() => setSource(null)} />
  return (
    <section className="position-check">
      <h2>Posiciones en Orca</h2>
      <small>
        Buscá posiciones individuales de SOL / USDC al 0,04 %. Al buscar, Jupiter recibe tu dirección pública y
        verificamos las posiciones en {rpcHost}. Se actualizan cada minuto en esta pantalla.
      </small>
      <button className="secondary" onClick={() => setSource('')}>
        Buscar posiciones
      </button>
      <details>
        <summary>Consultar una posición por su dirección</summary>
        <form
          className="watch"
          onSubmit={(e) => {
            e.preventDefault()
            const key = publicAddress(keyInput)
            if (key) {
              setSource(key)
              setKeyInput('')
            } else {
              setInvalidKey(true)
              setKeyInput('')
            }
          }}
        >
          <label className="field">
            Dirección de la posición o del NFT
            <input
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={invalidKey}
              onPaste={(e) => {
                e.preventDefault()
                const key = publicAddress(e.clipboardData.getData('text/plain'))
                setInvalidKey(!key)
                setKeyInput(key ?? '')
              }}
              onDrop={(e) => e.preventDefault()}
              onChange={(e) => editKey(e.target.value)}
              value={keyInput}
            />
          </label>
          <small>
            Usá solo una dirección pública. Nunca pegues claves ni frases de recuperación. Esta consulta usa {rpcHost} y
            busca el NFT en las cuentas asociadas de tu billetera, sin enviar tu dirección a Jupiter.
          </small>
          {invalidKey && (
            <small className="warning" role="alert">
              Revisá la dirección pública de la posición o del NFT.
            </small>
          )}
          <button className="secondary" disabled={!keyInput}>
            Verificar posición
          </button>
        </form>
      </details>
      <a className="link" href={ORCA_PORTFOLIO_URL} rel="noopener noreferrer" target="_blank">
        Ver cartera en Orca
      </a>
    </section>
  )
}

function PositionResults({
  address,
  market,
  source,
  stop,
}: {
  address: string
  market?: PlanMarket & { tick: number }
  source: string
  stop: () => void
}) {
  const lookup = useQuery({
    queryKey: ['orca-positions', address, source],
    queryFn: ({ signal }) => verifiedPositions(readOnlyConnection(signal), address, source, signal),
    retry: false,
    gcTime: 0,
    staleTime: 90_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  })
  const active = lookup.data?.positions.filter((p) => p.liquidity > 0n)
  return (
    <section className="position-check">
      <div className="row space wrap">
        <h2>Posiciones en Orca</h2>
        <button
          className="iconbtn"
          disabled={lookup.isFetching}
          aria-label="Actualizar posiciones"
          onClick={() => void lookup.refetch()}
        >
          <Icon name="refresh" />
        </button>
      </div>
      <small>
        {source ? 'Consulta individual · ' + short(source) : 'Búsqueda por dirección de billetera'} · Cada minuto
      </small>
      {lookup.isPending && !lookup.isPaused ? (
        <small role="status">Buscando posiciones en Solana…</small>
      ) : lookup.isError || lookup.isPaused || lookup.isStale ? (
        <small className="warning" role="alert">
          No se pudo completar la búsqueda. Reintentá o detené el seguimiento y consultá la posición en Orca.
        </small>
      ) : (
        <>
          {!active?.length && (
            <small>
              {source
                ? 'No se verificó una posición activa de este pool en las cuentas asociadas a esa billetera.'
                : 'Sin posiciones activas entre las cuentas revisadas. Si falta alguna, detené el seguimiento y buscala por su dirección.'}
            </small>
          )}
          {active?.map((p) => {
            const v = market && positionEstimate(p, market)
            return (
              <div key={p.address} className="detail-group">
                <div className="row space">
                  <b>SOL / USDC · 0,04 %</b>
                  <a
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link"
                    href={'https://solscan.io/account/' + p.address}
                  >
                    {short(p.address)}
                  </a>
                </div>
                {v ? (
                  <>
                    <div className="row space">
                      <b>{format(v.value)} USDC</b>
                      <strong className={v.inRange ? 'up' : 'warning'}>
                        {v.inRange ? 'En rango' : 'Fuera de rango'}
                      </strong>
                    </div>
                    <small>
                      {format(v.sol, 8)} SOL + {format(v.usdc, 6)} USDC
                    </small>
                    <small>
                      Rango de {format(v.lower, 6)} a {format(v.upper, 6)} USDC por SOL
                    </small>
                  </>
                ) : (
                  <small>Esperando precio vigente de Orca</small>
                )}
              </div>
            )
          })}
          {lookup.data?.partial && (
            <small className="warning">Resultado parcial. Revisamos los primeros 30 activos candidatos.</small>
          )}
          {!!active?.length && (
            <small>Capital estimado por separado. No incluye comisiones pendientes ni incentivos.</small>
          )}
        </>
      )}
      <div className="row space wrap">
        <a className="link" href={ORCA_PORTFOLIO_URL} rel="noopener noreferrer" target="_blank">
          Ver cartera en Orca
        </a>
        <button className="link" onClick={stop}>
          Detener seguimiento
        </button>
      </div>
    </section>
  )
}
