import { expect, test } from 'bun:test'
import { flashes, type FlashPage } from './flashes'
import type { TestClock } from './test-clock'

test('a time to measure that is no positive number throws instead of passing', async () => {
  const page: FlashPage = {
    screenshot: async () => new Uint8Array(),
    evaluate: async () => undefined as never,
  }
  const clock = { advance: async () => {} } as unknown as TestClock
  for (const seconds of [0, -1, NaN, Infinity]) {
    await expect(flashes(page, { seconds, clock })).rejects.toThrow(
      `theater: flashes needs seconds above 0 and finite, got ${seconds}`,
    )
  }
})
