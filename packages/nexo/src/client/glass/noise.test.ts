import { expect, test } from 'bun:test'
import { noise } from './noise'

test("Pixi's defaults: amount 0.5, a random seed", () => {
  const [a, b] = [noise(), noise()]
  expect(a.amount).toBe(0.5)
  expect(a.seed).toBeGreaterThanOrEqual(0)
  expect(a.seed).toBeLessThan(1)
  expect(a.seed).not.toBe(b.seed)
})

test('amount and seed are the uniforms of the next make', () => {
  const grain = noise({ amount: 0.2, seed: 3 })
  grain.amount = 0.7
  expect(grain.make(grain)).toMatchObject({
    passes: [{ uniforms: { uNoise: 0.7, uSeed: 3 } }],
    padding: 0,
  })
})
