import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Asset, historyFor, referenceHistory, date, digits, format, money, time, isStock, recent } from './data'
import { Coin, Icon, Change, Favorite, spark } from './ui'
import { isUsMarketOpen } from '../lib/market-hours'

const periods = [
  [1, '24 h'],
  [7, '7 d'],
  [30, '30 d'],
] as const
export function Chart({
  asset,
  choose,
  saved,
  favorite,
}: {
  asset: Asset
  choose: () => void
  saved: boolean
  favorite: () => void
}) {
  const [days, setDays] = useState(1)
  const [point, setPoint] = useState<number | null>(null)
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const history = useQuery({
    queryKey: ['chart', asset.id, days],
    queryFn: () => historyFor(asset.id, days),
    staleTime: 180000,
    retry: false,
  })
  const points = history.data ?? referenceHistory(asset, days)
  const end = points.length - 1
  const selected = point === null ? null : points[Math.min(point, end)]
  const values = points.map((p) => p[1])
  const min = Math.min(...values)
  const max = Math.max(...values)
  const diff = days === 1 ? asset.change : points.length ? (values[end] / values[0] - 1) * 100 : null
  const shown = selected?.[1] ?? asset.price
  const x = selected ? (Math.min(point!, end) / end) * 100 : 100
  const y = selected ? selected[1] : values[end]
  const top = max > min ? (100 * (max - y)) / (max - min) : 50
  const historical = points.length && !recent(points[end][0])
  return (
    <article className="panel market-chart">
      <div className="row space chart-controls">
        <div className="row">
          <button className="row pick-title" onClick={choose} aria-label={'Elegir activo de gráfico. ' + asset.name}>
            <Coin asset={asset} size={38} />
            <h2>{asset.name}</h2>
            <span className="muted">{asset.symbol}</span>
            <Icon name="down" size={16} />
          </button>
          <Favorite asset={asset} active={saved} onClick={favorite} />
        </div>
        <div className="segments">
          {periods.map(([n, name]) => (
            <button
              key={n}
              aria-pressed={days === n}
              onClick={() => {
                setDays(n)
                setPoint(null)
              }}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="row chart-numbers">
        <strong className="price">{money(shown)}</strong>
        {selected ? (
          <span className="muted">
            {date(selected[0])} · {time(selected[0])}
          </span>
        ) : (
          <span className={'badge ' + (diff != null && diff < 0 ? 'red' : '')}>
            <Change value={diff} />
          </span>
        )}
      </div>
      {isStock(asset) && (
        <small>
          Token de Backed (xStocks) · {isUsMarketOpen() ? 'Horario habitual de EE. UU.' : 'Fuera de horario de EE. UU.'}{' '}
          · Sin ajuste por feriados
        </small>
      )}
      {points.length > 1 ? (
        <>
          <div
            className="plot"
            role="img"
            aria-label={
              'Precio de ' +
              asset.symbol +
              ' durante ' +
              (days === 1 ? '24 horas' : days + ' días') +
              '. Mínimo ' +
              money(min) +
              '. Máximo ' +
              money(max)
            }
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              setPoint(Math.round(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * end))
            }}
            onPointerLeave={() => setPoint(null)}
            onPointerCancel={() => setPoint(null)}
          >
            {Array.from({ length: 5 }, (_, i) => (
              <div className="grid-line" key={i} style={{ top: i * 25 + '%' }}>
                <span>{format(max - ((max - min) * i) / 4, Math.max(digits(shown), max - min < 0.1 ? 5 : 2), 2)}</span>
              </div>
            ))}
            <svg className="series" aria-hidden="true" viewBox="0 0 800 200" preserveAspectRatio="none">
              <defs>
                <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--lime)" stopOpacity=".29" />
                  <stop offset="100%" stopColor="var(--lime)" stopOpacity=".012" />
                </linearGradient>
              </defs>
              <path fill={'url(#' + id + ')'} d={spark(values, 800, 200) + ' L800 207 L0 207 Z'} />
              <path
                d={spark(values, 800, 200)}
                fill="none"
                stroke="var(--lime)"
                strokeWidth="2.2"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {selected && <div className="cursor" style={{ left: x + '%' }} />}
            <span className="endpoint" style={{ left: x + '%', top: top + '%' }} />
          </div>
          <div className="axis">
            {[0, 0.25, 0.5, 0.75, 1].map((r) => {
              const t = points[Math.round(r * end)][0]
              return <span key={r}>{days === 1 ? time(t) : date(t)}</span>
            })}
          </div>
          {historical ? (
            <small className="history">
              Gráfico de referencia hasta el {date(points[end][0])} a las {time(points[end][0])}
            </small>
          ) : null}
        </>
      ) : (
        <div className="empty">
          <p>{history.isFetching ? 'Cargando historial…' : 'No se pudo cargar este período.'}</p>
          {!history.isFetching && (
            <button className="link" onClick={() => void history.refetch()}>
              Reintentar
            </button>
          )}
        </div>
      )}
    </article>
  )
}
