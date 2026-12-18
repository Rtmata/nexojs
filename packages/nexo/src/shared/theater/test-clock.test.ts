import { expect, test } from 'bun:test'
import { testClock, type ClockPage } from './test-clock'

/** A page that does nothing: enough for what fails before reaching it. */
const idle: ClockPage = {
  clock: {
    install: async () => {},
    pauseAt: async () => {},
    runFor: async () => {},
  },
  addInitScript: async () => undefined,
  evaluate: async () => undefined as never,
}

test('advance(Infinity) throws instead of stepping forever', async () => {
  const clock = await testClock(idle)
  await expect(clock.advance(Infinity)).rejects.toThrow(
    'theater: advance needs a finite number of ms, 0 or more, got Infinity',
  )
})

test("a page function needs its argument in the clock's page too", () => {
  const typed = () => {
    // @ts-expect-error the function's argument is left out
    void idle.evaluate((ms: number) => ms)
  }
  void typed
})
