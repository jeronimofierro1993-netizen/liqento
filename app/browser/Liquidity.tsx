import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { pilotRange, previewBudget, previewLiquidity } from '../lib/liquidity'
import { SOL_USDC_WHIRLPOOL } from '../lib/orca-pool'
import { format, percent, sol, usdc, time, whirlpool } from './data'
import { Coin, Icon } from './ui'

import { scenarioPrice, type SavedRange } from './rules'
export function PoolLink() {
  return (
    <article className="panel promotion">
      <div className="orbit-art" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
        <div className="usdc-disc">
          <Coin asset={usdc} size={77} />
        </div>
        <div className="sol-disc">
          <Coin asset={sol} size={88} />
        </div>
      </div>
      <div className="promo-text">
        <div className="eyebrow">ORCA · SOL / USDC</div>
        <h2>Simulá tu liquidez</h2>
        <p>Explorá qué pasa con tu posición si cambia el precio de SOL.</p>
        <a href="#liquidez" className="secondary">
          Abrir simulador
        </a>
      </div>
    </article>
  )
}
export function Liquidity({ save, initial }: { save: (range: SavedRange) => void; initial: SavedRange | null }) {
  const [manual, setManual] = useState(!!initial)
  const [manualPrice, setManualPrice] = useState(initial ? String(initial.entry) : '100')
  const [amount, setAmount] = useState(String(initial?.budget ?? 1000))
  const [move, setMove] = useState(initial?.move ?? -10)
  const [advanced, setAdvanced] = useState(false)
  const [stored, setStored] = useState(false)
  const pool = useQuery({
    queryKey: ['orca-current'],
    queryFn: whirlpool,
    retry: false,
    staleTime: 120000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    enabled: !manual,
  })
  const market = !pool.isStale && !pool.isError && !pool.isFetching ? pool.data : undefined
  const budget = previewBudget(amount)
  const price = manual ? scenarioPrice(manualPrice) : market?.price
  const useSaved = initial && manual && price === initial.entry
  const bounds = price
    ? useSaved
      ? initial
      : manual
        ? { lower: price * 0.8, upper: price * 1.25 }
        : pilotRange(market!)
    : null
  const at = (price ?? 0) * (1 + move / 100)
  const sim = bounds && budget && price ? previewLiquidity(budget, price, bounds, at) : undefined
  const share = sim ? (sim.position.sol * at) / sim.position.value : 0
  return (
    <div className="grid liquidity-page">
      <article className="panel setup">
        <div className="row">
          <div className="pair">
            <Coin asset={sol} />
            <Coin asset={usdc} />
          </div>
          <h2>SOL / USDC</h2>
          <span className="muted">Orca</span>
        </div>
        <div className="segments full">
          <button
            aria-pressed={!manual}
            onClick={() => {
              setManual(false)
              setStored(false)
              void pool.refetch()
            }}
          >
            Precio de Orca
          </button>
          <button
            aria-pressed={manual}
            onClick={() => {
              setManual(true)
              setStored(false)
            }}
          >
            Precio manual
          </button>
        </div>
        {manual ? (
          <label className="field">
            Precio inicial de SOL en USDC
            <input
              inputMode="decimal"
              value={manualPrice}
              onChange={(e) => {
                setManualPrice(e.target.value)
                setStored(false)
              }}
            />
            {!bounds && <small className="warning">Ingresá un precio entre 0,01 y 9.999.999 USDC.</small>}
          </label>
        ) : (
          <div className="row space">
            {market ? (
              <div>
                <b>1 SOL ≈ {format(market.price, 4)} USDC</b>
                <small>Leído a las {time(market.ts)} · Vigencia de 2 min</small>
              </div>
            ) : (
              <p className={pool.isFetching ? '' : 'warning'}>
                {pool.isFetching
                  ? 'Consultando Solana…'
                  : pool.isError
                    ? 'Orca no respondió. Reintentá o usá un precio manual.'
                    : 'El precio venció. Actualizalo para simular.'}
              </p>
            )}
            <button
              aria-label="Actualizar precio de Orca"
              className="iconbtn"
              disabled={pool.isFetching}
              onClick={() => {
                setStored(false)
                void pool.refetch()
              }}
            >
              <Icon name="refresh" />
            </button>
          </div>
        )}
        <label className="field">
          Monto en USDC
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value)
              setStored(false)
            }}
          />
        </label>
        {!budget && (
          <small className="warning">Usá al menos 1 USDC, sin separadores de miles y con hasta 6 decimales.</small>
        )}
        {bounds && sim && price && budget && (
          <>
            <div className="detail-group">
              <div className="row space">
                <span>Rango inicial</span>
                <b>
                  {format(bounds.lower, 3)} – {format(bounds.upper, 3)}
                </b>
              </div>
              <div className="row space">
                <span>Convertís en SOL</span>
                <b>{format(sim.initial.sol * price)} USDC</b>
              </div>
              <div className="row space">
                <span>Composición inicial</span>
                <b>
                  {format(sim.initial.sol, 5)} SOL + {format(sim.initial.usdc)} USDC
                </b>
              </div>
            </div>
            <button
              className="secondary"
              disabled={stored}
              onClick={() => {
                save({
                  lower: bounds.lower,
                  upper: bounds.upper,
                  budget,
                  entry: price,
                  move,
                  ts: Date.now(),
                  manual: (manual && !useSaved) || !!(useSaved && initial.manual),
                })
                setStored(true)
              }}
            >
              {stored ? 'Guardada en Mi cartera' : 'Guardar simulación'}
            </button>
            {stored && (
              <a className="link" href="#cartera">
                Ver mi cartera
              </a>
            )}
          </>
        )}
        <small>No se depositan fondos. Se excluyen comisiones, incentivos, deslizamiento y costos de red.</small>
      </article>
      <article className="panel scenario">
        <div className="row space">
          <h2>¿Y si cambia el precio?</h2>
          <button className="link" aria-pressed={advanced} onClick={() => setAdvanced(!advanced)}>
            {advanced ? 'Modo simple' : 'Modo avanzado'}
          </button>
        </div>
        <div className="scenario-value">{move === 0 ? 'Sin cambio' : percent(move)}</div>
        <input
          aria-label="Cambio del precio de SOL"
          min="-80"
          max="100"
          type="range"
          value={move}
          onChange={(e) => {
            setMove(Number(e.target.value))
            setStored(false)
          }}
        />
        <div className="segments full">
          {[-30, -10, 0, 10, 40].map((m) => (
            <button
              key={m}
              aria-pressed={m === move}
              onClick={() => {
                setMove(m)
                setStored(false)
              }}
            >
              {m === 0 ? 'Inicio' : (m > 0 ? '+' : '') + m + '%'}
            </button>
          ))}
        </div>
        {sim && bounds && price ? (
          <div className="scenario-details">
            <div className="row space wrap">
              <b>SOL a {format(at, 3)} USDC</b>
              <span className={sim.inRange ? 'up' : 'warning'}>
                {sim.inRange ? 'Dentro del rango' : 'Fuera del rango'}
              </span>
            </div>
            <div className="bar">
              <i style={{ width: 100 * share + '%' }} />
            </div>
            <div className="row space wrap">
              <span className="lime">{format(sim.position.sol, 6)} SOL</span>
              <span className="cyan">{format(sim.position.usdc)} USDC</span>
            </div>
            <p>
              {sim.inRange
                ? 'La posición puede generar comisiones de intercambio mientras esté en rango.'
                : at <= bounds.lower
                  ? 'Todo queda en SOL. Si sigue cayendo, tu posición pierde valor. No genera comisiones hasta volver al rango.'
                  : 'Todo queda en USDC. No participás de subas adicionales ni generás comisiones hasta volver al rango.'}
            </p>
            <div className="detail-group">
              <div className="row space">
                <span>Valor en la pool</span>
                <strong>{format(sim.position.value)} USDC</strong>
              </div>
              <div className="row space">
                <span>Guardando los mismos tokens</span>
                <b>{format(sim.hold)} USDC</b>
              </div>
              <div className="row space">
                <span>Diferencia antes de comisiones</span>
                <b>{format(sim.position.value - sim.hold)} USDC</b>
              </div>
            </div>
            {advanced && (
              <div className="technical">
                <p>
                  Pérdida impermanente de {format(Math.max(0, 100 * (1 - sim.position.value / sim.hold)), 2, 2)} %. El
                  rango de ejemplo va de −20 % a +25 %{' '}
                  {manual ? 'al precio indicado.' : 'ajustado a los ticks de Orca.'}
                </p>
                {!manual && market && (
                  <small>
                    Slot {market.slot} · Separación de ticks {market.tickSpacing}
                  </small>
                )}
                <a
                  className="link"
                  target="_blank"
                  rel="noreferrer"
                  href={'https://solscan.io/account/' + SOL_USDC_WHIRLPOOL}
                >
                  Consultar pool en Solscan
                </a>
              </div>
            )}
          </div>
        ) : (
          <p>Para ver los resultados, verificá el precio inicial y el monto.</p>
        )}
      </article>
    </div>
  )
}
