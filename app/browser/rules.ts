// Shared by the browser flow and Node tests, including the RPC limit on public endpoints.
export async function readBatches<Key, Value>(keys: Key[], read: (batch: Key[]) => Promise<Value[]>) {
  const batches = Array.from({ length: Math.ceil(keys.length / 10) }, (_, i) => keys.slice(i * 10, i * 10 + 10))
  return (
    await Promise.all(
      batches.map(async (batch) => {
        const rows = await read(batch)
        if (rows.length !== batch.length) throw Error('Respuesta incompleta de Solana')
        return rows
      }),
    )
  ).flat()
}

export type SavedRange = {
  lower: number
  upper: number
  entry: number
  budget: number
  ts: number
  manual: boolean
  move: number
}
export function validRange(s: SavedRange) {
  return (
    !!s &&
    typeof s.manual === 'boolean' &&
    Number.isInteger(s.move) &&
    s.move >= -80 &&
    s.move <= 100 &&
    [s.entry, s.budget, s.lower, s.upper, s.ts].every((n) => Number.isFinite(n) && n > 0) &&
    s.lower < s.entry &&
    s.upper > s.entry &&
    s.budget >= 1 &&
    s.budget < 1e9 &&
    s.entry >= 0.01 &&
    s.entry < 1e7
  )
}

export function scenarioPrice(input: string) {
  if (!/^\d{1,7}([.,]\d{0,16})?$/.test(input)) return undefined
  const n = Number(input.replace(',', '.'))
  return n >= 0.01 && n < 1e7 ? n : undefined
}
