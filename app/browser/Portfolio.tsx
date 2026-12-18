import { useEffect, useState } from 'react'
import {
  getWallets,
  type StandardConnectFeature,
  type StandardDisconnectFeature,
  type StandardEventsFeature,
  type Wallet,
} from '@wallet-standard/core'
import { useQuery } from '@tanstack/react-query'
import { Asset, balances, date, format, money, publicAddress, short, sol, usdc } from './data'
import { Coin, Icon, Modal } from './ui'
import type { SavedRange } from './rules'

type Extension = Wallet & {
  features: StandardConnectFeature & Partial<StandardEventsFeature & StandardDisconnectFeature>
}
export type Session = { address: string; wallet?: Extension }
type SetSession = (next: Session | null) => void

export function useWallet() {
  const [session, setSession] = useState<Session | null>(null)
  const wallet = session?.wallet
  useEffect(
    () =>
      wallet?.features['standard:events']?.on('change', ({ accounts }) => {
        if (accounts && !accounts.some((a) => a.address === session?.address)) setSession(null)
      }),
    [wallet, session?.address],
  )
  return { session, setSession }
}

export function Connect({
  session,
  update,
  close,
}: {
  session: Session | null
  update: SetSession
  close: () => void
}) {
  const [address, setAddress] = useState('')
  const [error, setError] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [extensions, setExtensions] = useState<Extension[]>([])
  useEffect(() => {
    const provider = getWallets()
    const scan = () =>
      setExtensions(
        provider
          .get()
          .filter((w): w is Extension => w.chains.includes('solana:mainnet') && !!w.features['standard:connect']),
      )
    scan()
    const a = provider.on('register', scan)
    const b = provider.on('unregister', scan)
    return () => {
      a()
      b()
    }
  }, [])
  function open(next: Session) {
    update(next)
    close()
    location.hash = 'cartera'
  }
  async function login(wallet: Extension) {
    setConnecting(true)
    setError('')
    try {
      const { accounts } = await wallet.features['standard:connect'].connect()
      const account = accounts.find((a) => a.chains.includes('solana:mainnet') && publicAddress(a.address))
      if (!account) throw Error()
      open({ address: account.address, wallet })
    } catch {
      setError('No pudimos conectar la extensión. Reintentá o consultá la dirección pública.')
    } finally {
      setConnecting(false)
    }
  }
  return (
    <Modal title={session ? 'Tu billetera' : 'Conectar billetera'} close={close}>
      {session ? (
        <>
          <div className="quote-box">
            <span>{session.wallet?.name ?? 'Solo lectura'}</span>
            <code>{session.address}</code>
          </div>
          <a
            className="secondary"
            target="_blank"
            rel="noreferrer"
            href={'https://solscan.io/account/' + session.address}
          >
            Consultar en Solscan
          </a>
          <button
            className="primary"
            onClick={() => {
              update(null)
              close()
              void session.wallet?.features['standard:disconnect']?.disconnect().catch(() => {})
            }}
          >
            Desconectar
          </button>
        </>
      ) : (
        <>
          <p>Solo lectura en Solana. No pedimos firmas ni guardamos tu dirección al cerrar la página.</p>
          {extensions.length ? (
            <div className="options">
              {extensions.map((wallet, i) => (
                <button className="pick" disabled={connecting} key={wallet.name + i} onClick={() => void login(wallet)}>
                  <Icon name="wallet" />
                  {wallet.name}
                </button>
              ))}
            </div>
          ) : (
            <small>
              No detectamos una extensión compatible. También podés consultar una cartera sin instalar nada.
            </small>
          )}
          <form
            className="watch"
            onSubmit={(e) => {
              e.preventDefault()
              const valid = publicAddress(address)
              if (valid) open({ address: valid })
              else setError('Revisá la dirección pública de Solana.')
            }}
          >
            <label className="field">
              Dirección pública de Solana
              <input
                autoComplete="off"
                spellCheck={false}
                placeholder="Pegá solo la dirección pública"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value)
                  setError('')
                }}
              />
            </label>
            <small>
              Nunca ingreses tu frase de recuperación ni tu clave privada. La consulta se envía al nodo RPC de Solana.
            </small>
            {error && (
              <span className="warning" role="alert">
                {error}
              </span>
            )}
            <button className="primary" disabled={!address.trim() || connecting}>
              Consultar cartera
            </button>
          </form>
        </>
      )}
    </Modal>
  )
}

export function Portfolio({
  session,
  connect,
  assets,
  saved,
  remove,
  reopen,
  trade,
}: {
  session: Session | null
  connect: () => void
  assets: Asset[]
  saved: SavedRange[]
  remove: (ts: number) => void
  reopen: (s: SavedRange) => void
  trade: (a: Asset) => void
}) {
  const address = session?.address
  const holdings = useQuery({
    queryKey: ['balances', address],
    queryFn: () => balances(address!),
    enabled: !!address,
    retry: false,
    gcTime: 0,
    staleTime: 30000,
  })
  const amounts = holdings.data ?? {}
  const list = assets.filter((a) => amounts[a.symbol] > 0)
  const total = list.reduce((sum, a) => sum + amounts[a.symbol] * a.price, 0)
  const current = assets.find((a) => a.id === sol.id)!
  const dollar = assets.find((a) => a.id === usdc.id)!
  const mark = current.price / dollar.price
  return (
    <div className="grid portfolio">
      <article className="panel holdings">
        <div className="row space">
          <h2>Mis activos</h2>
          {address && (
            <button className="iconbtn" aria-label="Actualizar saldos" onClick={() => void holdings.refetch()}>
              <Icon name="refresh" />
            </button>
          )}
        </div>
        {!address ? (
          <div className="empty">
            <div className="big-icon">
              <Icon name="wallet" size={32} />
            </div>
            <h2>Consultá tus saldos</h2>
            <p>
              Conectá una extensión o pegá una dirección pública de Solana para ver los activos compatibles y su valor
              en dólares.
            </p>
            <button className="primary" onClick={connect}>
              Conectar billetera
            </button>
          </div>
        ) : (
          <>
            <button className="link" onClick={connect}>
              {short(address)} · Solo lectura
            </button>
            {holdings.isLoading ? (
              <p>Consultando Solana…</p>
            ) : holdings.isError ? (
              <p className="warning">No se pudieron leer los saldos. Reintentá con el botón de actualización.</p>
            ) : (
              <>
                <strong className="price">{money(total)}</strong>
                <small>
                  Valor estimado de los activos compatibles. Solo SOL y cuentas asociadas estándar de USDC, USDT y
                  xStocks del catálogo.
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
            <a href={'https://solscan.io/account/' + address} target="_blank" rel="noreferrer" className="secondary">
              Ver actividad en Solscan
            </a>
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
