import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Connection } from '@solana/web3.js'
import { depositStatus, type Receipt } from './submit-deposit'

export type ReceiptStorage = {
  getItem: (key: string) => Promise<string | null>
  setItem: (key: string, value: string) => Promise<void>
  removeItem: (key: string) => Promise<void>
}

export function useDepositReceipt(connection: Connection, storage: ReceiptStorage, owner?: string) {
  const key = 'liqento-pending-lp-v1-' + owner
  const [saved, setSaved] = useState<{ key: string; receipt: Receipt | null }>()
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    if (!owner) return
    let active = true
    setUnavailable(false)
    storage
      .getItem(key)
      .then((raw) => {
        if (active) setSaved({ key, receipt: raw ? JSON.parse(raw) : null })
      })
      .catch(() => {
        if (active) setUnavailable(true)
      })
    return () => {
      active = false
    }
  }, [key, owner, storage])
  const receipt = saved?.key === key ? saved.receipt : null
  const status = useQuery({
    queryKey: ['deposit-receipt', receipt?.signature],
    queryFn: () => depositStatus(connection, receipt!),
    enabled: !!receipt,
    retry: false,
    gcTime: 0,
    refetchInterval: (q) =>
      q.state.data === 'confirmed' ||
      q.state.data === 'failed' ||
      q.state.data === 'expired' ||
      q.state.dataUpdateCount + q.state.errorUpdateCount >= 10
        ? false
        : 4000,
    refetchIntervalInBackground: false,
  })
  async function record(next: Receipt) {
    if (!owner || saved?.key !== key || unavailable || receipt || (await storage.getItem(key)))
      throw Error('Unresolved deposit')
    await storage.setItem(key, JSON.stringify(next))
    setSaved({ key, receipt: next })
  }
  async function clear() {
    if (!receipt || !['confirmed', 'failed', 'expired'].includes(status.data ?? '')) return
    try {
      await storage.removeItem(key)
      setSaved({ key, receipt: null })
    } catch {
      setUnavailable(true)
    }
  }
  return { receipt, loading: !!owner && saved?.key !== key, status, record, clear, unavailable }
}
