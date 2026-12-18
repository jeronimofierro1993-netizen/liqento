import { useEffect, useState } from 'react'
import { PublicKey } from '@solana/web3.js'
import encodeQR from 'qr'
import { planLink } from '../lib/deposit-link'
import { POOL_MAX_AGE_MS, planCurrent, type DepositPlan, type PlanMarket } from '../lib/liquidity'
import { depositCaps, simulateDeposit, DepositError, type CheckedDeposit } from '../lib/orca-deposit'
import { SOL_USDC_WHIRLPOOL } from '../lib/orca-pool'
import { useDepositQuote } from '../lib/use-deposit-quote'
import { useQuery } from '@tanstack/react-query'
import { balances, format, short, sol, usdc } from './data'
import { publicAddress, simulationConnection, rpcHost } from './read-only'
import { Coin, Icon, Modal } from './ui'
import { Approval } from './approval'

const errors = {
  wallet:
    'Usá la dirección pública de una billetera de Solana con saldo. Una dirección de pool o de contrato no sirve.',
  funds: 'La cuenta asociada no tiene suficientes USDC para ese monto.',
  arrays: 'Este rango requiere crear cuentas adicionales. Probá otro rango.',
  expired: 'El precio cambió o venció. Actualizá el cálculo.',
  simulation: 'Solana no pudo simular la apertura. Revisá que tengas SOL para la red y las cuentas nuevas.',
  range: 'El rango es demasiado ajustado para esta operación.',
  network: 'La red no coincide con Solana Mainnet.',
  sol: 'No se pudieron verificar los costos en SOL.',
  size: 'La operación no entra en una sola transacción.',
  integrity: 'La simulación no coincide con el depósito solicitado.',
}

function SendToMobile({ plan }: { plan: DepositPlan }) {
  const [show, setShow] = useState(false)
  const link = planLink(plan)
  return (
    <details className="deposit-mobile" onToggle={(e) => setShow(e.currentTarget.open)}>
      <summary>Continuar en LIQENTO para Android</summary>
      {show && (
        <div>
          <p>
            Requiere la versión de prueba de LIQENTO con depósitos integrados. El QR lleva el monto y el rango. En tu
            teléfono vas a revisar un precio nuevo antes de decidir.
          </p>
          <img
            alt="QR con el monto y el rango para LIQENTO"
            width={184}
            height={184}
            src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(encodeQR(link, 'svg', { border: 4 }))}
          />
          <a className="link" href={link}>
            Abrir en este teléfono
          </a>
        </div>
      )}
    </details>
  )
}

function CheckDeposit({
  plan,
  address,
  checked,
  update,
}: {
  plan: DepositPlan
  address?: string
  checked: CheckedDeposit | null
  update: (result: CheckedDeposit | null) => void
}) {
  const [input, setInput] = useState(address ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [controller, setController] = useState<AbortController | null>(null)
  useEffect(() => () => controller?.abort(), [controller])
  const funds = useQuery({
    queryKey: ['balances', address],
    queryFn: ({ signal }) => balances(address!, signal),
    enabled: !!address && input === address,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  function edit(text: string) {
    setError('')
    const value = text.trim()
    if (!/^[1-9A-HJ-NP-Za-km-z]{0,44}$/.test(value)) {
      setInput('')
      setError('Pegá solo la dirección pública completa de Solana.')
    } else setInput(value)
  }
  async function check() {
    const key = publicAddress(input)
    if (!key) {
      setError(errors.wallet)
      return
    }
    if (busy) return
    const attempt = new AbortController()
    setController(attempt)
    setBusy(true)
    setError('')
    try {
      const result = await simulateDeposit(simulationConnection(attempt.signal), plan, new PublicKey(key))
      if (!attempt.signal.aborted) update(result)
    } catch (e) {
      if (!attempt.signal.aborted)
        setError(
          e instanceof DepositError
            ? errors[e.code]
            : 'No pudimos verificar la operación en Solana. Reintentá en unos segundos.',
        )
    } finally {
      setBusy(false)
    }
  }
  return checked ? (
    <>
      <section className="fund-check" role="status">
        <b className="up">Simulación completada</b>
        <small>{short(checked.owner)} · No se enviaron fondos.</small>
        <div className="row space">
          <span>Uso estimado</span>
          <b>{format(Number(checked.spent) / 1e6, 6)} USDC</b>
        </div>
        <div className="row space">
          <span>Comisión de red</span>
          <b>{format(checked.feeLamports / 1e9, 9)} SOL</b>
        </div>
        <div className="row space">
          <span>Creación de cuentas</span>
          <b>{format(checked.accountRent / 1e9, 9)} SOL</b>
        </div>
        <small>
          Puede hacer falta SOL adicional para una cuenta temporal. Aunque falle el depósito, la red puede cobrar la
          comisión.
        </small>
      </section>
      <button
        className="link"
        onClick={() => {
          update(null)
          setError('')
        }}
      >
        Volver a comprobar
      </button>
    </>
  ) : (
    <form
      className="deposit-check watch"
      onSubmit={(e) => {
        e.preventDefault()
        void check()
      }}
    >
      <label className="field">
        Dirección pública de Solana
        <input
          aria-invalid={!!error}
          value={input}
          onChange={(e) => edit(e.target.value)}
          onDrop={(e) => e.preventDefault()}
          onPaste={(e) => {
            e.preventDefault()
            const key = publicAddress(e.clipboardData.getData('text/plain'))
            if (key) edit(key)
            else {
              setInput('')
              setError(errors.wallet)
            }
          }}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          disabled={busy}
          placeholder="Solo tu dirección pública"
        />
      </label>
      <small>
        El nodo {rpcHost} recibe la dirección y simula la operación sin firma. Nunca ingreses claves ni frases de
        recuperación.
      </small>
      {address && input === address && funds.data && (
        <small>
          Disponible en la cuenta asociada · {format(funds.data.USDC ?? 0, 6)} USDC · {format(funds.data.SOL ?? 0, 8)}{' '}
          SOL
        </small>
      )}
      {address && input === address && funds.data && (funds.data.USDC ?? 0) < plan.budget && (
        <small className="warning">
          Faltan {format(plan.budget - (funds.data.USDC ?? 0), 6)} USDC para cubrir el monto.
        </small>
      )}
      {error && (
        <small className="warning" role="alert">
          {error}
        </small>
      )}
      <button className="primary" disabled={busy || !input}>
        {busy ? 'Comprobando en Solana…' : 'Simular con mi dirección'}
      </button>
    </form>
  )
}

export function DepositReview({
  plan,
  latest,
  close,
  address,
}: {
  plan: DepositPlan
  latest?: PlanMarket
  close: () => void
  address?: string
}) {
  const [expired, setExpired] = useState(false)
  const [checked, setChecked] = useState<CheckedDeposit | null>(null)
  const [locked, setLocked] = useState(false)
  const [inspect, setInspect] = useState(!!address)
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, plan.market.ts + POOL_MAX_AGE_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [plan.market.ts])
  const current = !expired && planCurrent(plan, latest)
  const caps = (() => {
    try {
      return depositCaps(plan)
    } catch {
      return null
    }
  })()
  const quote = useDepositQuote(current && caps ? caps.swap.toString() : undefined)
  const ref = !quote.isStale && !quote.isError && !quote.isFetching ? quote.data : undefined
  const part = caps ? (Number(caps.swap) / Number(caps.total)) * 100 : 0
  return (
    <Modal
      title="Revisar depósito"
      close={() => {
        if (!locked) close()
      }}
    >
      {current && caps && !locked ? (
        <>
          <div className="deposit-summary">
            <div className="pair">
              <Coin asset={sol} size={28} />
              <Coin asset={usdc} size={28} />
            </div>
            <b>SOL / USDC</b>
            <span>Orca · 0,04 %</span>
          </div>
          <section className="deposit-budget">
            <small>Monto máximo</small>
            <strong>{format(plan.budget, 6)} USDC</strong>
            <div className="bar" aria-hidden="true">
              <i style={{ width: part + '%' }} />
            </div>
            <div className="row space">
              <span>Se convierten a SOL</span>
              <b className="lime">{format(Number(caps.swap) / 1e6, 6)} USDC</b>
            </div>
            <div className="row space">
              <span>Disponibles para el pool</span>
              <b className="cyan">{format(Number(caps.maxB) / 1e6, 6)} USDC</b>
            </div>
            <div className="row space">
              <span>Rango por SOL</span>
              <b>
                {format(plan.bounds.lower, 5)} – {format(plan.bounds.upper, 5)} USDC
              </b>
            </div>
          </section>
          <p className="deposit-caption">
            El cambio y la apertura se preparan juntos. Si sobra SOL o USDC, queda en tu billetera.
          </p>
          <details className="deposit-tech">
            <summary>Precio, límites y riesgos</summary>
            <p>
              Por la conversión exigimos al menos {format(Number(caps.minSol) / 1e9, 9)} SOL. El margen del 0,5 % frente
              al precio del pool incluye la comisión y el impacto del cambio.
            </p>
            <p>
              {quote.isFetching
                ? 'Consultando referencia…'
                : ref
                  ? 'Jupiter estima ' +
                    format(ref.sol, 8) +
                    ' SOL como comparación. El cambio se realiza en el pool de Orca.'
                  : 'Sin referencia vigente de Jupiter. La operación se calcula con el precio del pool.'}
            </p>
            <p>
              La posición puede perder valor. Fuera del rango deja de generar comisiones. Necesitás SOL para abrir las
              cuentas y pagar la red, que puede cobrar incluso si falla el intento.
            </p>
            <code>{SOL_USDC_WHIRLPOOL}</code>
          </details>
          {!inspect ? (
            <button className="primary" onClick={() => setInspect(true)}>
              <Icon name="shield" size={18} />
              Comprobar en Solana
            </button>
          ) : (
            <CheckDeposit plan={plan} address={address} checked={checked} update={setChecked} />
          )}
        </>
      ) : (
        !locked && (
          <>
            <p className="warning" role="alert">
              {caps ? 'El precio venció o cambió de rango. Actualizá la lectura antes de continuar.' : errors.range}
            </p>
            <button className="primary" onClick={close}>
              Volver al cálculo
            </button>
          </>
        )
      )}
      <Approval checked={current ? checked : null} locked={locked} lock={setLocked} close={close} />
      {current && caps && !locked && <SendToMobile plan={plan} />}
    </Modal>
  )
}
