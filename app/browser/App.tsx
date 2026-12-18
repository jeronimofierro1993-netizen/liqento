import { useEffect, useState } from 'react'
import { Image } from 'react-native'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Asset, catalog, date, isStock, markets, recent, short, time, sol } from './data'
import { AssetsTable, Icon, PickAsset, Search, matches } from './ui'
import { Chart } from './Chart'
import { Swap } from './Swap'
import { Liquidity, PoolLink } from './Liquidity'
import { validRange, type SavedRange } from './rules'
import { WatchDialog, Portfolio, type View } from './Portfolio'

const pages = [
  { id: 'invertir', label: 'Invertir', icon: 'invest' },
  { id: 'mercados', label: 'Mercados', icon: 'markets' },
  { id: 'liquidez', label: 'Liquidez', icon: 'liquidity' },
  { id: 'cartera', label: 'Mi cartera', icon: 'portfolio' },
] as const
const currentPage = () => pages.find((p) => p.id === location.hash.slice(1)) ?? pages[0]
const client = new QueryClient()
function useSaved<T>(name: string, valid: (v: T) => boolean) {
  const [values, set] = useState<T[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(name) ?? '[]')
      return Array.isArray(parsed) ? parsed.filter(valid) : []
    } catch {
      return []
    }
  })
  const [failed, setFailed] = useState(false)
  function update(next: T[]) {
    set(next)
    try {
      localStorage.setItem(name, JSON.stringify(next))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return [values, update, failed] as const
}

function Desktop() {
  const [page, setPage] = useState(currentPage)
  const [assetId, setAssetId] = useState(sol.id)
  const [filter, setFilter] = useState('Acciones')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('default')
  const [dialog, setDialog] = useState<'watch' | 'pick' | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [favorites, setFavorites, favError] = useSaved<string>('liqento-favorites', (v) => typeof v === 'string')
  const [ranges, setRanges, rangeError] = useSaved<SavedRange>('liqento-ranges-v1', validRange)
  const [selectedRange, setSelectedRange] = useState<SavedRange | null>(null)
  const feeds = useQuery({
    queryKey: ['market'],
    queryFn: markets,
    retry: false,
    refetchInterval: 120000,
    staleTime: 60000,
  })
  const assets = feeds.data ?? catalog
  const selected = assets.find((a) => a.id === assetId) ?? sol
  const oldest = Math.min(...assets.map((a) => a.ts))
  const ref = !feeds.data || !recent(oldest) || feeds.isError
  const liveText = feeds.isFetching
    ? 'Actualizando…'
    : (ref ? 'Referencia · ' + date(oldest) + ' · ' : 'Actualizado ') + time(oldest)
  const visible = assets.filter(
    (a) =>
      matches(a, query) && (filter === 'Favoritos' ? favorites.includes(a.id) : isStock(a) === (filter === 'Acciones')),
  )
  if (sort === 'high') visible.sort((a, b) => b.price - a.price)
  if (sort === 'up') visible.sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity))
  if (sort === 'down') visible.sort((a, b) => (a.change ?? Infinity) - (b.change ?? Infinity))
  function favorite(a: Asset) {
    setFavorites(favorites.includes(a.id) ? favorites.filter((id) => id !== a.id) : [...favorites, a.id])
  }
  function focus(a: Asset) {
    setAssetId(a.id)
    setDialog(null)
    if (page.id !== 'invertir') location.hash = 'invertir'
    window.scrollTo({ top: 0 })
  }
  useEffect(() => {
    document.documentElement.lang = 'es'
    const navigate = () => {
      const next = currentPage()
      setPage(next)
      if (next.id !== 'liquidez') setSelectedRange(null)
      setDialog(null)
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    document.title = page.label + ' · LIQENTO'
  }, [page.label])
  const table = { saved: favorites, favorite, select: focus }
  return (
    <div className="web-app">
      <header className="header">
        <div className="frame navbar">
          <a href="#invertir" className="brand" aria-label="LIQENTO · Inicio">
            <Image
              accessibilityLabel="LIQENTO"
              source={require('../assets/images/logo.png')}
              resizeMode="contain"
              style={{ width: 136, height: 37 }}
            />
          </a>
          <nav aria-label="Principal">
            {pages.map((p) => (
              <a href={'#' + p.id} key={p.id} aria-current={p === page ? 'page' : undefined}>
                <Icon name={p.icon} />
                {p.label}
              </a>
            ))}
          </nav>
          <button className={'connect ' + (view ? 'connected' : '')} onClick={() => setDialog('watch')}>
            <Icon name="wallet" size={19} />
            {view ? (view.kind === 'address' ? short(view.address) : 'Ejemplo') : 'Consultar saldos'}
          </button>
        </div>
      </header>
      <main className="frame">
        <div className="row space page-title">
          <h1>
            {page.label}
            <em>.</em>
          </h1>
          {page.id === 'liquidez' ? (
            <a className="link" href="#cartera">
              Mis simulaciones
            </a>
          ) : (
            <button
              className="refresh"
              disabled={feeds.isFetching}
              onClick={() => void feeds.refetch()}
              aria-label={'Actualizar mercados. ' + liveText}
              title="Actualizar mercados"
            >
              <span>{liveText}</span>
              <Icon name="refresh" size={16} />
            </button>
          )}
        </div>
        {(favError || rangeError) && (
          <p className="warning">El navegador bloqueó el guardado. Los cambios solo durarán en esta pestaña.</p>
        )}
        {page.id === 'invertir' && (
          <div className="grid dashboard">
            <Chart
              asset={selected}
              key={assetId}
              choose={() => setDialog('pick')}
              saved={favorites.includes(assetId)}
              favorite={() => favorite(selected)}
            />
            {selected.mint ? (
              <Swap key={'swap' + assetId} assets={assets} selected={selected} />
            ) : (
              <article className="panel reference">
                <h2>{selected.name}</h2>
                <p>
                  Este activo se muestra como referencia de mercado. El intercambio está disponible para SOL, dólares
                  digitales y los xStocks del catálogo en Solana.
                </p>
                <button className="secondary" onClick={() => favorite(selected)}>
                  {favorites.includes(assetId) ? 'Quitar de favoritos' : 'Guardar en favoritos'}
                </button>
                <button className="primary" onClick={() => focus(sol)}>
                  Ver SOL / USDC
                </button>
              </article>
            )}
            <article className="panel list-panel">
              <div className="row space section-title">
                <h2>Acciones tokenizadas</h2>
                <a
                  className="link"
                  href="#mercados"
                  onClick={() => {
                    setQuery('')
                    setFilter('Acciones')
                  }}
                >
                  Ver todas
                </a>
              </div>
              <AssetsTable list={assets.filter(isStock).slice(0, 5)} {...table} />
              <small>Tokens de Backed (xStocks) en Solana. Su precio puede diferir de la acción.</small>
            </article>
            <div className="aside">
              <PoolLink />
              <div className="safety">
                <Icon name="shield" size={22} />
                <div>
                  <b>Consulta de solo lectura</b>
                  <p>Usá tu dirección pública de Solana. LIQENTO web no te pide conectar una billetera ni firmar.</p>
                </div>
              </div>
            </div>
          </div>
        )}
        {page.id === 'mercados' && (
          <article className="panel list-panel catalog">
            <div className="market-tools">
              <div className="segments">
                {['Acciones', 'Cripto', 'Favoritos'].map((tab) => (
                  <button
                    key={tab}
                    aria-pressed={filter === tab}
                    onClick={() => {
                      setFilter(tab)
                      setQuery('')
                    }}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              <Search value={query} onChange={setQuery} />
              <label className="sort">
                <select value={sort} aria-label="Ordenar mercados" onChange={(e) => setSort(e.target.value)}>
                  <option value="default">Orden inicial</option>
                  <option value="high">Mayor precio</option>
                  <option value="up">Mayores subas</option>
                  <option value="down">Mayores bajas</option>
                </select>
                <Icon name="down" size={16} />
              </label>
            </div>
            {filter === 'Acciones' && (
              <p>Acciones tokenizadas por Backed (xStocks) en Solana. El precio puede diferir del de la acción.</p>
            )}
            {filter === 'Favoritos' && !favorites.length ? (
              <div className="empty">
                <Icon name="star" size={34} />
                <p>Marcá la estrella de un activo para seguirlo acá.</p>
              </div>
            ) : (
              <AssetsTable list={visible} {...table} />
            )}
          </article>
        )}
        {page.id === 'liquidez' && (
          <Liquidity
            address={view?.kind === 'address' ? view.address : undefined}
            initial={selectedRange}
            save={(r) => setRanges([r, ...ranges])}
          />
        )}
        {page.id === 'cartera' && (
          <Portfolio
            view={view}
            showDialog={() => setDialog('watch')}
            assets={assets}
            saved={ranges}
            remove={(ts) => setRanges(ranges.filter((s) => s.ts !== ts))}
            reopen={(s) => {
              setSelectedRange(s)
              location.hash = 'liquidez'
            }}
            trade={focus}
          />
        )}
      </main>
      <footer className="frame row space wrap">
        <span>
          Datos de{' '}
          <a href="https://www.coingecko.com" rel="noreferrer" target="_blank">
            CoinGecko
          </a>{' '}
          · Precios indicativos
        </span>
        <span className="row">
          <span className="sol-logo">
            <i />
            <i />
            <i />
          </span>{' '}
          Solana Mainnet
        </span>
      </footer>
      {dialog === 'watch' && <WatchDialog close={() => setDialog(null)} view={view} update={setView} />}
      {dialog === 'pick' && <PickAsset assets={assets} close={() => setDialog(null)} pick={focus} />}
    </div>
  )
}
export function WebApp() {
  return (
    <QueryClientProvider client={client}>
      <Desktop />
    </QueryClientProvider>
  )
}
