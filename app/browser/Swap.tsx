import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getQuote, routeLabel } from '../lib/jupiter-quote'
import { AppConfig } from '../constants/app-config'
import { toBaseUnits, fromBaseUnits } from '../lib/tokens'
import { Asset, format, money, isStock, usdc, sol, recent } from './data'
import { Coin, Icon, Modal, PickAsset } from './ui'

function Review({ from, to, amount, close }: { from: Asset; to: Asset; amount: string; close: () => void }) {
  const quote = useQuery({
    queryKey: ['quote', from.mint, to.mint, amount],
    queryFn: async () => {
      const result = await getQuote({ amount, inputMint: from.mint!, outputMint: to.mint! })
      if (
        result.inputMint !== from.mint ||
        result.outputMint !== to.mint ||
        result.inAmount !== amount ||
        result.slippageBps !== AppConfig.slippageBps ||
        !/^[1-9]\d{0,19}$/.test(result.outAmount) ||
        !/^[1-9]\d{0,19}$/.test(result.otherAmountThreshold) ||
        BigInt(result.otherAmountThreshold) > BigInt(result.outAmount) ||
        !Array.isArray(result.routePlan) ||
        !result.routePlan.length ||
        !result.routePlan.every((step) => typeof step?.swapInfo?.label === 'string')
      )
        throw Error('Cotización no válida')
      return result
    },
    staleTime: 30000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const value = quote.data
  return (
    <Modal title="Revisar intercambio" close={close}>
      <div className="quote-box">
        <div className="row space">
          <span>Entregás</span>
          <b>
            {format(fromBaseUnits(amount, from.decimals!), from.decimals)} {from.symbol}
          </b>
        </div>
        {quote.isFetching ? (
          <p>Consultando a Jupiter…</p>
        ) : value && !quote.isStale && !quote.isError ? (
          <>
            <div className="row space">
              <span>Recibirías</span>
              <b>
                {format(fromBaseUnits(value.outAmount, to.decimals!), to.decimals)} {to.symbol}
              </b>
            </div>
            <div className="row space">
              <span>Mínimo estimado</span>
              <b>
                {format(fromBaseUnits(value.otherAmountThreshold, to.decimals!), to.decimals)} {to.symbol}
              </b>
            </div>
            <div className="row space">
              <span>Ruta</span>
              <b>{routeLabel(value)}</b>
            </div>
            <div className="row space">
              <span>Deslizamiento</span>
              <b>{format(value.slippageBps / 100)} %</b>
            </div>
          </>
        ) : (
          <>
            <p className="warning">{quote.isError ? 'Jupiter no devolvió una cotización.' : 'La cotización venció.'}</p>
            <button className="link" onClick={() => void quote.refetch()}>
              Volver a cotizar
            </button>
          </>
        )}
      </div>
      {(isStock(from) || isStock(to)) && (
        <p>
          Los xStocks son tokens emitidos por Backed. Su precio puede diferir del de la acción y tienen riesgo de
          emisor.
        </p>
      )}
      {value && !quote.isFetching && !quote.isStale && !quote.isError && (
        <>
          <p>
            Vas a salir a jup.ag. Ahí tenés que volver a ingresar el monto y revisar el par y el precio. Si aparece una
            alerta de seguridad, cancelá.
          </p>
          <a
            href={'https://jup.ag/swap/' + from.mint + '-' + to.mint}
            rel="noopener noreferrer"
            target="_blank"
            className="primary"
          >
            Abrir Jupiter
          </a>
        </>
      )}
    </Modal>
  )
}

export function Swap({ assets, selected }: { assets: Asset[]; selected: Asset }) {
  const [fromId, setFromId] = useState(selected.symbol === 'USDC' ? sol.id : usdc.id)
  const [toId, setToId] = useState(selected.mint ? selected.id : sol.id)
  const [amount, setAmount] = useState('100')
  const [dialog, setDialog] = useState<'from' | 'to' | 'quote' | 'info' | null>(null)
  const from = assets.find((a) => a.id === fromId)!
  const to = assets.find((a) => a.id === toId)!
  const value = Number(amount.replace(',', '.'))
  const raw =
    /^\d{1,12}([.,]\d*)?$/.test(amount) && (amount.split(/[.,]/)[1]?.length ?? 0) <= (from.decimals ?? 0)
      ? toBaseUnits(amount, from.decimals!)
      : null
  const units = raw && BigInt(raw) <= 18446744073709551615n ? raw : null
  const receive = (value * from.price) / to.price
  const rate = from.price / to.price
  const close = () => setDialog(null)
  function tokenButton(a: Asset, side: 'from' | 'to') {
    return (
      <button
        className="token-button"
        aria-label={(side === 'from' ? 'Entregás ' : 'Recibís ') + a.symbol}
        onClick={() => setDialog(side)}
      >
        <Coin asset={a} size={28} />
        {a.symbol}
        <Icon size={16} name="down" />
      </button>
    )
  }
  return (
    <article className="panel swap">
      <div className="row space">
        <h2>Intercambiar</h2>
        <button className="iconbtn" aria-label="Información del intercambio" onClick={() => setDialog('info')}>
          <Icon name="info" />
        </button>
      </div>
      <div className="swapper">
        <div className="swap-field">
          <label htmlFor="swap-input">Entregás</label>
          <div className="row space">
            <input
              id="swap-input"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onFocus={(e) => e.target.select()}
              placeholder="0"
            />
            {tokenButton(from, 'from')}
          </div>
          <small>{units ? '≈ ' + money(value * from.price) : 'Ingresá un monto válido'}</small>
        </div>
        <button
          className="flip"
          aria-label="Invertir par"
          onClick={() => {
            setFromId(toId)
            setToId(fromId)
            setAmount(units ? String(Number(receive.toFixed(Math.min(8, to.decimals!)))) : '')
          }}
        >
          <Icon name="swap" size={20} />
        </button>
        <div className="swap-field">
          <span>Recibís aprox.</span>
          <div className="row space">
            <output className="receive" htmlFor="swap-input">
              {units ? format(receive, Math.min(to.decimals!, 6)) : '—'}
            </output>
            {tokenButton(to, 'to')}
          </div>
          <small>{units ? '≈ ' + money(value * from.price) : '—'}</small>
        </div>
      </div>
      <div className="swap-rate row space">
        <span>
          1 {to.symbol} ≈ {format(1 / rate, 6)} {from.symbol}
        </span>
        <span>{recent(from.ts) && recent(to.ts) ? 'Estimado' : 'Referencia'}</span>
      </div>
      <button className="primary" disabled={!units} onClick={() => setDialog('quote')}>
        Revisar intercambio
      </button>
      {dialog === 'info' && (
        <Modal title="Cómo funciona" close={close}>
          <p>
            La estimación usa los precios de CoinGecko. Al revisar consultamos una ruta de Jupiter con una tolerancia de
            0,5 %. El precio puede cambiar. La operación se confirma en Jupiter con tu billetera.
          </p>
          <button className="primary" onClick={close}>
            Entendido
          </button>
        </Modal>
      )}
      {(dialog === 'from' || dialog === 'to') && (
        <PickAsset
          close={close}
          assets={assets.filter((a) => a.mint && a.id !== (dialog === 'from' ? to.id : from.id))}
          pick={(a) => {
            if (dialog === 'from') setFromId(a.id)
            else {
              setToId(a.id)
            }
            close()
          }}
        />
      )}
      {dialog === 'quote' && units && <Review amount={units} from={from} to={to} close={close} />}
    </article>
  )
}
