import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readBatches, scenarioPrice, validRange } from '../browser/rules.ts'

test('groups the portfolio into at most 10 accounts per request and preserves index alignment', async () => {
  const keys = Array.from({ length: 15 }, (_, i) => i)
  const sizes = []
  const result = await readBatches(keys, async (batch) => {
    sizes.push(batch.length)
    return batch.map((key) => (key === 9 ? null : key))
  })
  assert.deepEqual(sizes, [10, 5])
  assert.deepEqual(
    result,
    keys.map((key) => (key === 9 ? null : key)),
  )
})
test('a partial response or failed batch cannot produce a portfolio estimate', async () => {
  await assert.rejects(
    readBatches([1, 2], async () => [1]),
    /incompleta/,
  )
  await assert.rejects(
    readBatches(Array(15).fill(0), async (batch) => {
      if (batch.length < 10) throw Error('offline')
      return batch
    }),
    /offline/,
  )
})
test('manual prices support decimal commas and reject non-finite, ambiguous and out-of-range values', () => {
  assert.equal(scenarioPrice('100,50'), 100.5)
  assert.equal(scenarioPrice('0.01'), 0.01)
  for (const v of ['', '100,5.0', '0.001', '1e2', '-1', 'Infinity', 'NaN', '10000000'])
    assert.equal(scenarioPrice(v), undefined)
})
test('a stored scenario retains its move and must have an entry between its bounds', () => {
  const state = { entry: 100, lower: 80, upper: 125, budget: 10000, ts: Date.now(), manual: true, move: 40 }
  assert.ok(validRange(JSON.parse(JSON.stringify(state))))
  for (const patch of [{ move: undefined }, { move: 101 }, { entry: 0 }, { upper: 99 }, { budget: 0 }, { ts: NaN }]) {
    assert.equal(validRange({ ...state, ...patch }), false)
  }
})
