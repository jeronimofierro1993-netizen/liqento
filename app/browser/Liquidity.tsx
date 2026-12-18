import { useState } from 'react'
import { depositCaps } from '../lib/orca-deposit'
import { DepositReview } from './DepositReview'
import { useOrca } from './use-orca'
import {
  alignedRange,
  planDeposit,
  previewBudget,
  previewLiquidity,
  selectedRange,
  type RangeChoice,
  type DepositPlan,
} from '../lib/liquidity'
import { SOL_USDC_WHIRLPOOL } from '../lib/orca-pool'
import { format, percent, sol, usdc } from './data'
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
        <h2>Liquidez en LIQENTO</h2>
        <p>Simulá un rango y prepará tu depósito en USDC.</p>
        <a href="#liquidez" className="secondary">
          Ver el pool
        </a>
      </div>
    </article>
  )
}
export function Liquidity({
  save,
  initial,
  address,
}: {
  save: (range: SavedRange) => void
  initial: SavedRange | null
  address?: string
}) {
  const [manual, setManual] = useState(!!initial)
  const [manualPrice, setManualPrice] = useState(initial ? String(initial.entry) : '100')
  const [amount, setAmount] = useState(String(initial?.budget ?? 1000))
  const [move, setMove] = useState(initial?.move ?? -10)
  const [advanced, setAdvanced] = useState(false)
  const [savedKey, setSavedKey] = useState('')
  const setStored = (state: boolean) => setSavedKey(state ? saveKey : '')
  const [choice, setChoice] = useState<RangeChoice>(initial ? 'custom' : 'standard')
  const [floor, setFloor] = useState(initial ? initial.lower.toFixed(6) : '')
  const [ceiling, setCeiling] = useState(initial ? initial.upper.toFixed(6) : '')
  const [edited, setEdited] = useState(false)
  const [review, setReview] = useState<DepositPlan | null>(null)
  const { pool, market } = useOrca(!manual)
  const budget = previewBudget(amount)
  const price = manual ? scenarioPrice(manualPrice) : market?.price
  const useSaved = !!initial && manual && price === initial.entry && !edited
  const desired =
    price && (useSaved ? { lower: initial.lower, upper: initial.upper } : selectedRange(price, choice, floor, ceiling))
  const bounds =
    desired && price
      ? manual
        ? desired.lower > 0 && desired.lower < price && desired.upper > price
          ? desired
          : null
        : market && alignedRange(market, desired)
      : null
  const prepared = market && desired && planDeposit(market, amount, desired)
  const caps = (() => {
    try {
      return prepared ? depositCaps(prepared) : null
    } catch {
      return null
    }
  })()
  const at = (price ?? 0) * (1 + move / 100)
  const sim = bounds && budget && price ? previewLiquidity(budget, price, bounds, at) : undefined
  const saveKey = [price, budget, bounds?.lower, bounds?.upper, move, manual].join(':')
  const stored = savedKey === saveKey
  const share = sim ? (sim.position.sol * at) / sim.position.value : 0
  function selectBand(next: RangeChoice) {
    if (next === 'custom' && price && !floor && !ceiling) {
      setFloor((price * 0.8).toFixed(6))
      setCeiling((price * 1.25).toFixed(6))
    }
    setChoice(next)
    setEdited(true)
    setStored(false)
  }
  function prepare() {
    const next = market && desired && planDeposit(market, amount, desired)
    if (next) setReview(next)
    else void pool.refetch()
  }
  return (
    <div className="grid liquidity-page">
      <article className="panel setup">
        <div className="row pool-heading">
          <div className="pair">
            <Coin asset={sol} />
            <Coin asset={usdc} />
          </div>
          <h2>SOL / USDC</h2>
          <span className="muted">Orca · 0,04 %</span>
        </div>
        <div className="segments full">
          <button
            aria-pressed={!manual}
            onClick={() => {
              setManual(false)
              setStored(false)
              if (!manual) void pool.refetch()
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
            {!price && <small className="warning">Ingresá un precio entre 0,01 y 9.999.999 USDC.</small>}
          </label>
        ) : (
          <div className="row space live-price">
            {market ? (
              <div>
                <b>1 SOL ≈ {format(market.price, 4)} USDC</b>
                <small>
                  <i />
                  {pool.isFetching
                    ? 'Actualizando…'
                    : 'Leído a las ' + new Date(market.ts).toLocaleTimeString('es-AR', { hourCycle: 'h23' })}{' '}
                  · Cada 30 s
                </small>
              </div>
            ) : (
              <p className={pool.isFetching ? '' : 'warning'}>
                {pool.isFetching
                  ? 'Consultando Solana…'
                  : pool.isError || pool.isPaused
                    ? 'No pudimos validar el pool de Orca. Reintentá o simulá con precio manual.'
                    : 'El precio venció. Actualizalo para continuar.'}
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
        <div className="band-control">
          <span>Rango de precios</span>
          <div className="segments full">
            {(
              [
                ['standard', '−20 / +25 %'],
                ['narrow', '±5 %'],
                ['custom', 'Personalizado'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} aria-pressed={choice === id} onClick={() => selectBand(id)}>
                {label}
              </button>
            ))}
          </div>
          {choice === 'custom' && (
            <div className="band-inputs">
              <label className="field">
                Mínimo en USDC
                <input
                  inputMode="decimal"
                  value={floor}
                  onChange={(e) => {
                    setFloor(e.target.value)
                    setEdited(true)
                    setStored(false)
                  }}
                />
              </label>
              <label className="field">
                Máximo en USDC
                <input
                  inputMode="decimal"
                  value={ceiling}
                  onChange={(e) => {
                    setCeiling(e.target.value)
                    setEdited(true)
                    setStored(false)
                  }}
                />
              </label>
            </div>
          )}
          {price && !bounds && (
            <small className="warning" role="alert">
              Usá hasta 6 decimales y dejá el precio inicial entre los límites. Este flujo prepara depósitos con ambos
              activos.
            </small>
          )}
        </div>
        {bounds && sim && price && budget && (
          <>
            <div className="detail-group">
              <div className="row space">
                <span>{manual ? 'Rango inicial' : 'Rango ajustado a Orca'}</span>
                <b>
                  {format(bounds.lower, 6)} – {format(bounds.upper, 6)}
                </b>
              </div>
              <div className="row space">
                <span>Conversión estimada a SOL</span>
                <b>{format(caps ? Number(caps.swap) / 1e6 : sim.initial.sol * price, 2)} USDC</b>
              </div>
              <div className="row space">
                <span>Composición teórica</span>
                <b>
                  {format(sim.initial.sol, 6)} SOL + {format(sim.initial.usdc)} USDC
                </b>
              </div>
            </div>
            {!manual &&
              market &&
              desired &&
              (caps ? (
                <div className="review-cta">
                  <button className="primary" disabled={pool.isFetching} onClick={prepare}>
                    Preparar depósito
                  </button>
                  <small>Verificá el monto y el rango acá mismo. No se mueven fondos.</small>
                </div>
              ) : (
                <small className="warning">No se puede estimar la conversión con este monto y rango.</small>
              ))}
            {manual && (
              <small>Solo simulación. Elegí «Precio de Orca» para preparar un depósito con datos actuales.</small>
            )}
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
            {savedKey && (
              <a className="link" href="#cartera">
                Ver la última simulación guardada
              </a>
            )}
          </>
        )}
        <small>Las simulaciones excluyen comisiones, incentivos, deslizamiento y costos de red.</small>
      </article>
      {review && <DepositReview plan={review} latest={market} address={address} close={() => setReview(null)} />}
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
                <span>Valor en el pool</span>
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
                  Pérdida impermanente de {format(Math.max(0, 100 * (1 - sim.position.value / sim.hold)), 2, 2)} %.{' '}
                  {manual ? 'El precio es de simulación.' : 'Los límites se ajustan a los ticks del pool.'}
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
