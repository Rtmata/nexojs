/**
 * The particle benchmark: 10k and 100k particles moving every frame in
 * Chromium in a real window (a GPU), frame CPU time (update + draw)
 * against a 16 ms frame, with Pixi's two `dynamicProperties` rows
 * (position and rotation every frame, or everything). Not a test: run
 * it by hand.
 *
 *   NEXO_BENCH_GPU=nvidia DISPLAY=:1 bun packages/nexo/src/client/island/particles.bench.ts
 */
import { chromium } from 'playwright'
import { benchGpu, benchLaunch } from '../../../../../scripts/bench-gpu'

const entry = new URL('./particles.bench.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const browser = await chromium.launch(benchLaunch())
const page = await browser.newPage()
await page.setContent('<!doctype html><title>particles benchmark</title>')
await page.addScriptTag({ content: code })
console.log(`GPU: ${await benchGpu(page)}`)

const FRAMES = 130
const ms = (n: number) => n.toFixed(2).padStart(7)
console.log(
  'particles  dynamic            backend  update med/p95    draw med/p95      total med/p95   under 16 ms (p95)',
)
for (const count of [10_000, 100_000])
  for (const dynamic of ['position+rotation', 'all'] as const)
    for (const backend of ['cable', 'island'] as const) {
      const r = await page.evaluate(
        ([count, frames, backend, dynamic]) =>
          (window as any).particlesBench.run(count, frames, backend, dynamic),
        [count, FRAMES, backend, dynamic] as const,
      )
      const row = [r.update, r.draw, r.total].map(
        (s) => `${ms(s.median)} ${ms(s.p95)}`,
      )
      console.log(
        `${String(count).padStart(9)}  ${dynamic.padEnd(17)}  ${backend.padEnd(7)}  ${row.join('  ')}   ${r.total.p95 < 16 ? 'yes' : 'no'}`,
      )
    }
await browser.close()
