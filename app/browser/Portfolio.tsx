import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Asset, balances, date, format, money, short, sol, usdc } from './data'
import { publicAddress, rpcHost } from './read-only'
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
  const current = assets.find((a) => a.id === sol.id)!
  const dollar = assets.find((a) => a.id === usdc.id)!
  const mark = current.price / dollar.price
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
            <small className={mark >= s.lower && mark < s.upper ? 'up' : 'warning'}>
              Guardian · {mark >= s.lower && mark < s.upper ? 'En rango' : 'Fuera del rango'} a {format(mark)} USDC
              según CoinGecko
            </small>
            <button className="link" onClick={() => reopen(s)}>
              Volver a simular
            </button>
          </div>
        ))}
      </article>
    </div>
  )
}
