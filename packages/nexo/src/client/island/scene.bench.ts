/**
 * The scene benchmark, in Chromium in a real window (a GPU), CPU time
 * against a 16 ms frame, three scenes on today's code: a 10 000-tile
 * world scrolling as one group (culling off and on, and where a frame's
 * time goes), a level of 300 texts, 50 graphics, 20 bitmap texts and
 * three filters (prepare, and prepareInSteps in 8 ms steps, against
 * the first draw), and 1000 graphics
 * drawing the same tree (against one texture of it), and 1000 squares
 * filled with linear or radial gradients, still or made anew each frame
 * (the frame's time and the gradient pictures held). Each frame's
 * time is the CPU's, and beside it the GPU's own for the same work
 * (a timer query; where the browser has none, it says so). Each case runs
 * several times on a fixed seed: the median of the runs, and their
 * lowest and highest. Not a test: run it by hand.
 *
 *   NEXO_BENCH_GPU=nvidia DISPLAY=:1 bun packages/nexo/src/client/island/scene.bench.ts
 */
import { chromium } from 'playwright'
import { benchGpu, benchLaunch } from '../../../../../scripts/bench-gpu'

const entry = new URL('./scene.bench.fixture.ts', import.meta.url).pathname
const built = await Bun.build({ entrypoints: [entry], format: 'iife' })
if (!built.success) throw new AggregateError(built.logs, 'bundle failed')
const code = await built.outputs[0]!.text()

const browser = await chromium.launch(benchLaunch())
const page = await browser.newPage()
await page.setContent('<!doctype html><title>scene benchmark</title>')
await page.addScriptTag({ content: code })
const bench = (call: string, ...args: unknown[]) =>
  page.evaluate(([call, args]) => (window as any).sceneBench[call](...args), [
    call,
    args,
  ] as const)

const [RUNS, FRAMES] = [7, 130]
const ms = (n: number) => n.toFixed(2).padStart(7)
/** The median of the runs, and their lowest and highest. */
const runs = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return `${ms(sorted[Math.floor(sorted.length / 2)]!)}  ${ms(sorted[0]!)} – ${ms(sorted.at(-1)!).trim()}`
}
/**
 * Where the drawing time of one run goes: each function's own time in
 * a sampling profile, counting only the samples inside island's
 * drawing (under `drawFramed`) or `prepare`, apart for each.
 */
async function whereTimeGoes(label: string, run: () => Promise<unknown>) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 50 })
  await cdp.send('Profiler.start')
  await run()
  const { profile } = await cdp.send('Profiler.stop')
  await cdp.detach()
  const parent = new Map<number, number>()
  for (const n of profile.nodes)
    for (const child of n.children ?? []) parent.set(child, n.id)
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  const nameOf = (id: number) => byId.get(id)!.callFrame.functionName
  const tally = new Map<string, Map<string, number>>()
  for (const id of profile.samples ?? []) {
    const stack: string[] = []
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at))
      stack.push(nameOf(at))
    const preparing = stack.some((name) => /^prepare\d*$/.test(name))
    if (!preparing && !stack.includes('drawFramed')) continue
    const walk = preparing ? 'prepare' : 'draw'
    const own = tally.get(walk) ?? new Map<string, number>()
    tally.set(walk, own)
    const name = stack[0] || '(anonymous)'
    own.set(name, (own.get(name) ?? 0) + 1)
  }
  for (const [walk, own] of tally) {
    const total = [...own.values()].reduce((sum, n) => sum + n, 0)
    console.log(`  own time inside ${walk}, ${label} (${total} samples):`)
    const top = [...own].sort((a, b) => b[1] - a[1]).slice(0, 12)
    for (const [name, n] of top)
      console.log(`  ${((100 * n) / total).toFixed(1).padStart(5)} %  ${name}`)
  }
}
/** The GPU's median per frame over the runs as `runs` prints the CPU's, or why a run has none. */
const gpuRuns = (all: ({ median: number } | string)[]) => {
  const missing = all.find((gpu) => typeof gpu === 'string')
  if (missing !== undefined) return `GPU: ${missing}`
  return runs(all.map((gpu) => (gpu as { median: number }).median))
}
const repeat = async <T>(times: number, run: () => Promise<T>) => {
  const all: T[] = []
  for (let i = 0; i < times; i++) all.push(await run())
  return all
}

console.log(`GPU: ${await benchGpu(page)}`)
console.log(
  `${RUNS} runs each; columns: median of the runs, lowest – highest\n`,
)

console.log('Scrolling world, 10 000 tiles in one moving group, draw per frame')
console.log(
  'culling  backend   median frame          p95 frame             GPU median frame',
)
for (const culled of [false, true])
  for (const backend of ['cable', 'island'] as const) {
    const all = await repeat(RUNS, () =>
      bench('scroll', FRAMES, culled, backend),
    )
    console.log(
      `${(culled ? 'on' : 'off').padEnd(7)}  ${backend.padEnd(7)}  ${runs(all.map((r) => r.median))}   ${runs(all.map((r) => r.p95))}   ${gpuRuns(all.map((r) => r.gpu))}`,
    )
  }
await whereTimeGoes('culling off, cable', () =>
  bench('scroll', FRAMES, false, 'cable'),
)

console.log(
  '\nPreparing a level, 300 texts, 50 graphics, 20 bitmap texts, 3 filters, all new',
)
const cold = await repeat(RUNS, () => bench('level', 'none'))
const ready = await repeat(RUNS, () => bench('level', 'prepare'))
const stepped = await repeat(RUNS, () => bench('level', 'steps'))
console.log(`bitmapFont made          ${runs(cold.map((r) => r.fontMs))}`)
console.log(`first draw, no prepare   ${runs(cold.map((r) => r.firstDraw))}`)
console.log(`prepare                  ${runs(ready.map((r) => r.prepareMs))}`)
console.log(`first draw after prepare ${runs(ready.map((r) => r.firstDraw))}`)
console.log(`second draw              ${runs(cold.map((r) => r.secondDraw))}`)
console.log(
  `prepareInSteps, 8 ms steps: frames ${runs(stepped.map((r) => r.steps.frames))}`,
)
console.log(
  `  longest step            ${runs(stepped.map((r) => r.steps.longest))}`,
)
console.log(
  `  first draw after        ${runs(stepped.map((r) => r.firstDraw))}`,
)
await whereTimeGoes('a level prepared, then drawn twice', () =>
  bench('level', 'prepare'),
)

console.log('\nForest, 1000 equal trees (3 circles and a polygon, filled)')
for (const as of ['graphics', 'texture'] as const) {
  const all = await repeat(RUNS, () => bench('forest', FRAMES, as))
  if (as === 'texture')
    console.log(`texture: generateTexture ${runs(all.map((r) => r.makeMs))}`)
  console.log(`${as}: first draw     ${runs(all.map((r) => r.firstDraw))}`)
  console.log(`${as}: steady draw    ${runs(all.map((r) => r.steady.median))}`)
  console.log(`${as}: GPU per frame  ${gpuRuns(all.map((r) => r.gpu))}`)
}
await whereTimeGoes('graphics forest', () =>
  bench('forest', FRAMES, 'graphics'),
)
const triangulated = await repeat(RUNS, () => bench('triangulate'))
console.log(`triangulating 1000 trees alone ${runs(triangulated)}`)

console.log('\nGradients, 1000 rounded squares, each filled with one')
console.log(
  'kind    animated  median frame          p95 frame             GPU median frame      held at the end',
)
for (const kind of ['linear', 'radial'] as const)
  for (const animated of [false, true]) {
    const all = await repeat(RUNS, () =>
      bench('gradients', FRAMES, kind, animated),
    )
    const { gradients, recordings, textures } = all[0]!.held
    console.log(
      `${kind.padEnd(6)}  ${(animated ? 'yes' : 'no').padEnd(8)}  ${runs(all.map((r) => r.steady.median))}   ${runs(all.map((r) => r.steady.p95))}   ${gpuRuns(all.map((r) => r.gpu))}   gradients ${gradients}, recordings ${recordings}, textures ${textures}`,
    )
  }
await whereTimeGoes('radial gradients made anew each frame', () =>
  bench('gradients', FRAMES, 'radial', true),
)
await browser.close()
