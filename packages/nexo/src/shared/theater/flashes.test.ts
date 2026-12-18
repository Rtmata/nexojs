import { expect, test } from 'bun:test'
import { flashes, type FlashPage } from './flashes'
import type { TestClock } from './test-clock'

const clock = { advance: async () => {} } as unknown as TestClock

test('a time to measure shorter than one frame, or no finite number, throws instead of passing', async () => {
  const page: FlashPage = {
    screenshot: async () => new Uint8Array(),
    evaluate: async () => undefined as never,
  }
  for (const seconds of [0, 0.005, -1, NaN, Infinity]) {
    await expect(flashes(page, { seconds, clock })).rejects.toThrow(
      `theater: flashes measures at least one 16 ms frame: seconds of 0.008 or more, and finite; got ${seconds}`,
    )
  }
})

test('cells that flash in different seconds are not one flashing area', async () => {
  // The top-left region's first 10 cells flash 5 times in the first second, its next 10 in the third: never more than its safe area (16 cells) at once.
  const side = 24
  const regionCells = Array.from(
    { length: 64 },
    (_, i) => (i >> 3) * side + (i & 7),
  )
  const first = new Set(regionCells.slice(0, 10))
  const third = new Set(regionCells.slice(10, 20))
  let frame = 0
  const page: FlashPage = {
    screenshot: async () => new Uint8Array(),
    evaluate: (async (fn: unknown) => {
      if (typeof fn === 'string') return undefined
      const t = frame++ * 16
      const lit = Math.floor(t / 100) % 2 === 1
      return Array.from({ length: side * side }, (_, cell) => {
        const flashing =
          (first.has(cell) && t < 1000) ||
          (third.has(cell) && t >= 2000 && t < 3000)
        const v = flashing && lit ? 255 : 0
        return { r: v, g: v, b: v }
      })
    }) as FlashPage['evaluate'],
  }
  const report = await flashes(page, { seconds: 3, clock })
  expect(report.regions[0]).toMatchObject({ perSecond: 0, fails: false })
})

test('a page function needs its argument; only an expression goes alone', () => {
  const page = {} as FlashPage
  const typed = () => {
    // @ts-expect-error the function's argument is left out
    void page.evaluate((cells: number) => cells)
    void page.evaluate('1 + 1')
  }
  void typed
})
