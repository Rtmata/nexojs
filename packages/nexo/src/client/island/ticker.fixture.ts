/** island's ticker on a test page, on the platform's requestAnimationFrame. */
import { ticker } from './index'

;(window as any).tickerTest = {
  start() {
    const w = window as any
    w.ticks = []
    w.stop = new AbortController()
    ticker(({ dt }) => w.ticks.push(Math.round(dt)), { signal: w.stop.signal })
  },
}
