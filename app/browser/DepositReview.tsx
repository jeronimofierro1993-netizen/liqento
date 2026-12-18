import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { POOL_MAX_AGE_MS, planCurrent, type DepositPlan, type PlanMarket } from '../lib/liquidity'
import { ORCA_POOL_URL, SOL_USDC_WHIRLPOOL } from '../lib/orca-pool'
import { useDepositQuote } from '../lib/use-deposit-quote'
import { balances, format, short, sol, usdc } from './data'
import { Coin, Icon, Modal } from './ui'

function CopyValue({ label, value }: { label: string; value: number }) {
  const [state, setState] = useState<'idle' | 'ok' | 'manual'>('idle')
  // Orca expects an ungrouped decimal, even when our Spanish display uses commas.
  const plain = String(Number(value.toFixed(6)))
  return (
    <button
      type="button"
      className="deposit-copy"
      aria-label={'Copiar ' + label + ' ' + plain}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(plain)
          setState('ok')
        } catch {
          setState('manual')
        }
      }}
    >
      <span>{label}</span>
      <b>
        {plain} <Icon name={state === 'ok' ? 'check' : 'copy'} size={15} />
      </b>
      {state !== 'idle' && <small role="status">{state === 'ok' ? 'Copiado' : 'Seleccioná y copiá el valor'}</small>}
    </button>
  )
}

function CheckFunds({ address, budget }: { address: string; budget: number }) {
  const check = useQuery({
    queryKey: ['balances', address],
    queryFn: ({ signal }) => balances(address, signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  if (check.isFetching) return <small>Consultando saldos de {short(address)}…</small>
  if (check.isError || !check.data)
    return <small className="warning">No pudimos verificar los saldos. Revisalos en Orca.</small>
  const available = check.data.USDC ?? 0
  const native = check.data.SOL ?? 0
  return (
    <div className="fund-check">
      <small>
        {short(address)} · {format(available, 6)} USDC en la cuenta asociada y {format(native, 6)} SOL
      </small>
      {available < budget && (
        <small className="warning">
          Faltan {format(budget - available, 6)} USDC en esa cuenta para cubrir el monto.
        </small>
      )}
      {native === 0 && <small className="warning">Esta dirección no tiene SOL para los costos de red.</small>}
    </div>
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
  useEffect(() => {
    const remaining = plan.market.ts + POOL_MAX_AGE_MS - Date.now()
    const timer = setTimeout(() => setExpired(true), Math.max(0, remaining))
    return () => clearTimeout(timer)
  }, [plan.market.ts])
  const valid = !expired && planCurrent(plan, latest)
  const quote = useDepositQuote(valid ? plan.swapUnits : undefined)
  const reference = !quote.isStale && !quote.isError && !quote.isFetching ? quote.data : undefined
  return (
    <Modal title="Revisar depósito" close={close}>
      <div className="deposit-summary">
        <div className="pair">
          <Coin asset={sol} size={29} />
          <Coin asset={usdc} size={29} />
        </div>
        <b>SOL / USDC</b>
        <span>Orca · 0,04 %</span>
      </div>
      {valid ? (
        <>
          <div className="deposit-steps">
            <b>1. Copiá los valores para Orca</b>
            <div className="deposit-values">
              <CopyValue label="Precio mínimo" value={plan.bounds.lower} />
              <CopyValue label="Precio máximo" value={plan.bounds.upper} />
              <CopyValue label="Monto total en USDC" value={plan.budget} />
            </div>
            <small>
              El enlace abre el pool. Ingresá cada valor en Orca. El precio se expresa en USDC por SOL. La lectura vale
              60 s desde la consulta.
            </small>
          </div>
          <div className="deposit-steps">
            <b>2. Activá Autoswap en Orca</b>
            <p>
              Usá solo el campo USDC. Del total, se convertirían unos {format(plan.swapUsdc, 6)} USDC a SOL y quedarían{' '}
              {format(plan.keepUsdc, 6)} USDC.
            </p>
            <div className="reference-line" aria-live="polite">
              {quote.isFetching ? (
                'Consultando a Jupiter…'
              ) : reference ? (
                <>
                  Jupiter estima {format(reference.sol, 8)} SOL por esa conversión. Mínimo de referencia{' '}
                  {format(reference.minimumSol, 8)} SOL con 0,5 % de tolerancia. Orca vuelve a cotizar.
                </>
              ) : (
                <>
                  {quote.isError ? 'Jupiter no respondió con una referencia válida.' : 'Referencia de Jupiter vencida.'}{' '}
                  <button className="link" onClick={() => void quote.refetch()}>
                    Volver a cotizar
                  </button>
                </>
              )}
            </div>
            {address && <CheckFunds address={address} budget={plan.budget} />}
          </div>
          <div className="deposit-steps">
            <b>3. Revisá antes de firmar</b>
            <p>
              Verificá en www.orca.so el par, el rango, la conversión y los costos. Reservá SOL para la red y la
              apertura. Si aparece una alerta, cancelá.
            </p>
            <details>
              <summary>Dirección del pool en Solana</summary>
              <code>{SOL_USDC_WHIRLPOOL}</code>
            </details>
          </div>
          <a
            href={ORCA_POOL_URL}
            className="primary"
            target="_blank"
            rel="noopener noreferrer"
            onClick={(event) => {
              if (!planCurrent(plan, latest)) {
                event.preventDefault()
                setExpired(true)
              }
            }}
          >
            Continuar en Orca
          </a>
        </>
      ) : (
        <>
          <p className="warning" role="alert">
            El precio venció, cambió de rango o dejó de estar disponible. Volvé a revisar los importes con una lectura
            nueva.
          </p>
          <button className="primary" onClick={close}>
            Volver al pool
          </button>
        </>
      )}
    </Modal>
  )
}
