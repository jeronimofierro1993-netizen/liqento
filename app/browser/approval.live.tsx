// Only bundled for an explicitly targeted, reviewed release origin.
import { useEffect, useRef, useState } from 'react'
import { getWallets, StandardConnect, type StandardConnectFeature, type Wallet } from '@wallet-standard/core'
import { SolanaSignTransaction, type SolanaSignTransactionFeature } from '@solana/wallet-standard-features'
import { Connection, VersionedTransaction } from '@solana/web3.js'
import { rpcEndpoint } from './read-only'
import { authorizeDeposit, readyToSign } from '../lib/submit-deposit'
import { useDepositReceipt } from '../lib/use-deposit-receipt'
import { short } from './data'
import type { ApprovalProps } from './approval'

const chain = 'solana:mainnet'
const storage = {
  getItem: async (key: string) => sessionStorage.getItem(key),
  setItem: async (key: string, value: string) => sessionStorage.setItem(key, value),
  removeItem: async (key: string) => sessionStorage.removeItem(key),
}
function features(wallet: Wallet) {
  return wallet.features as Partial<SolanaSignTransactionFeature & StandardConnectFeature>
}
const allowed = () =>
  window.isSecureContext &&
  window.top === window.self &&
  window.location.origin === process.env.EXPO_PUBLIC_LIQENTO_SIGNING_ORIGIN

export function Approval({ checked, locked, lock, close }: ApprovalProps) {
  const [connection] = useState(
    () => new Connection(rpcEndpoint, { commitment: 'confirmed', disableRetryOnRateLimit: true }),
  )
  const [wallets, setWallets] = useState<Wallet[] | null>(null)
  const [selected, setSelected] = useState<Wallet | null>(null)
  const [error, setError] = useState('')
  const [requesting, setRequesting] = useState(false)
  const [submittedOwner, setSubmittedOwner] = useState<string>()
  const current = checked?.owner ?? submittedOwner
  const { receipt, status, loading, unavailable, record, clear } = useDepositReceipt(connection, storage, current)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!checked) return
    const timeout = setTimeout(() => tick((n) => n + 1), Math.max(0, checked.createdAt + 30001 - Date.now()))
    return () => clearTimeout(timeout)
  }, [checked])
  const session = useRef(true)
  const busy = useRef(false)
  useEffect(() => {
    session.current = true
    return () => {
      session.current = false
    }
  }, [])
  useEffect(() => {
    setSelected(null)
    setError('')
    setWallets(null)
  }, [checked?.owner])
  if (!allowed()) return <small className="warning">Firma deshabilitada para este origen.</small>
  if (receipt)
    return (
      <>
        <b>
          {status.data === 'confirmed'
            ? 'Posición abierta'
            : status.data === 'failed'
              ? 'El depósito falló'
              : status.data === 'expired'
                ? 'El plazo venció sin confirmar el depósito.'
                : status.data === 'unverified'
                  ? 'Transacción confirmada. Falta verificar la posición.'
                  : 'Verificando el depósito'}
        </b>
        <code>{receipt.signature}</code>
        <small>Dirección de la posición</small>
        <code>{receipt.position}</code>
        {status.data === 'confirmed' || status.data === 'failed' ? (
          <button
            className="primary"
            onClick={async () => {
              await clear()
              close()
            }}
          >
            Listo
          </button>
        ) : (
          <>
            <p>Verificá la firma y la posición en tu billetera antes de repetir el depósito.</p>
            <button className="secondary" onClick={() => void status.refetch()}>
              Consultar confirmación
            </button>
            {status.data === 'expired' && (
              <button
                className="secondary"
                disabled={status.isFetching || status.isError}
                onClick={async () => {
                  await clear()
                  close()
                }}
              >
                Verifiqué que no se abrió la posición. Descartar comprobante
              </button>
            )}
            <button className="link" onClick={close}>
              Cerrar y conservar el comprobante
            </button>
          </>
        )}
      </>
    )
  if (locked) return <p role="status">Revisá la operación en tu billetera. Cancelá si ves una alerta.</p>
  if (!checked) return null
  const verified = checked
  const key = verified.owner
  async function connect(wallet: Wallet) {
    if (busy.current || !allowed()) return
    busy.current = true
    setRequesting(true)
    try {
      const result = await features(wallet)[StandardConnect]?.connect()
      if (
        !result?.accounts.some(
          (a) => a.address === key && a.chains.includes(chain) && a.features.includes(SolanaSignTransaction),
        )
      )
        throw Error()
      setSelected(wallet)
      setError('')
    } catch {
      setError('Conexión cancelada o cuenta distinta. Usá la dirección de la simulación.')
    } finally {
      busy.current = false
      setRequesting(false)
    }
  }
  async function approve() {
    if (busy.current || !selected || !allowed() || loading || unavailable || !readyToSign(verified)) return
    const wallet = selected
    const account = () => wallet.accounts.find((a) => a.address === key && a.chains.includes(chain))
    busy.current = true
    setSubmittedOwner(key)
    lock(true)
    setError('')
    try {
      await authorizeDeposit(
        connection,
        verified,
        () => (allowed() && session.current ? account()?.address : undefined),
        async (tx) => {
          const a = account(),
            signer = features(wallet)[SolanaSignTransaction]
          if (!a || !signer) throw Error()
          const [result] = await signer.signTransaction({ account: a, transaction: tx.serialize(), chain })
          return VersionedTransaction.deserialize(result.signedTransaction)
        },
        record,
      )
    } catch {
      setError('La autorización se canceló, venció o cambió la cuenta. Volvé a comprobar antes de reintentar.')
      lock(false)
    } finally {
      busy.current = false
    }
  }
  if (unavailable) return <small className="warning">No se pudo recuperar el estado de depósitos pendientes.</small>
  return (
    <>
      <small>
        Firmá únicamente desde {short(key)}. Revisá el máximo en USDC y los costos en SOL. Cancelá ante cualquier
        alerta.
      </small>
      {!wallets ? (
        <button
          className="primary"
          onClick={() => {
            setWallets(
              getWallets()
                .get()
                .filter(
                  (w) =>
                    w.chains.includes(chain) &&
                    !!features(w)[StandardConnect] &&
                    features(w)[SolanaSignTransaction]?.supportedTransactionVersions.includes(0),
                ),
            )
          }}
        >
          Elegir billetera Solana
        </button>
      ) : !wallets.length ? (
        <p>El navegador no tiene una billetera Solana compatible.</p>
      ) : !selected ? (
        wallets.map((w, i) => (
          <button key={i} className="secondary" disabled={requesting} onClick={() => void connect(w)}>
            Conectar {w.name}
          </button>
        ))
      ) : (
        <button className="primary" disabled={loading || !readyToSign(verified)} onClick={() => void approve()}>
          Revisar y firmar en {selected.name}
        </button>
      )}
      {error && (
        <small className="warning" role="alert">
          {error}
        </small>
      )}
      {!readyToSign(verified) && <small className="warning">Repetí la simulación antes de firmar.</small>}
    </>
  )
}
