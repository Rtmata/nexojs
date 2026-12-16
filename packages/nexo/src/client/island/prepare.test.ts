/** prepare and prepareInSteps without a GPU: what they make, and that they draw nothing. */
import { expect, test } from 'bun:test'
import { filter } from '../glass/filter'
import type { FilterPlan } from '../line/nodes'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import type { BitmapFont } from './font/bitmap-font'
import { bitmapText } from './font/bitmap-text'
import { circle, fill, graphics, smoothGraphics } from './graphics'
import { group, sprite, tiling } from './nodes'
import { prepare, prepareInSteps } from './prepare'
import { renderer, resourcesOf } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }

/** A renderer on a 100 × 100 surface that counts the batches and textures it makes, and what it draws. */
function recording(signal = life.signal) {
  const made = {
    batches: [] as (string | undefined)[],
    textures: [] as unknown[],
    shaders: [] as string[],
    recordings: 0,
    tilingPrograms: 0,
  }
  const drawn = { quads: 0, flushes: 0, replays: 0 }
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    batch: (_gpu: unknown, options: { fragment?: string }) => (
      made.batches.push(options.fragment ?? 'plain'),
      {}
    ),
    addQuad: () => void drawn.quads++,
    addTriangles: () => void drawn.quads++,
    flush: () => void drawn.flushes++,
    recording: () => (made.recordings++, {}),
    replay: () => void drawn.replays++,
    texture: (_gpu: unknown, source: unknown) => (
      made.textures.push(source),
      box
    ),
    upload: () => {},
    SDF_FRAGMENT: 'sdf',
    prepareFilters: (_gpu: unknown, plans: FilterPlan[]) =>
      made.shaders.push(
        ...plans.flatMap((p) =>
          [...p.passes, ...(p.screened ?? [])].map((pass) => pass.fragment),
        ),
      ),
    prepareTiling: () => void made.tilingPrograms++,
    MASK_FRAGMENT: 'mask',
    BLEND_FRAGMENTS: { overlay: 'overlay' },
  } as unknown as QuadBackend<null>
  const view = renderer(null, { signal, backend })
  return { view, made, drawn }
}

test('prepare makes the batches a draw would use, and draws nothing', () => {
  const { view, made, drawn } = recording()
  const stage = group()
  add(stage, sprite(box), life)
  prepare(view, stage)
  expect(made.batches).toEqual(['plain'])
  expect(drawn).toEqual({ quads: 0, flushes: 0, replays: 0 })
  draw(view, stage)
  expect(made.batches).toHaveLength(1) // the draw uses what prepare made
})

test("prepare cuts curves at the renderer's curveTolerance as it is when prepare runs: the draw after it cuts nothing again", () => {
  const { view } = recording()
  view.curveTolerance = 0.03 // changed after the renderer was made, before prepare
  const g = graphics()
  circle(g, 0, 0, 40)
  fill(g, [1, 0, 0, 1])
  const counted = { cuts: 0 }
  {
    // each time its curves are cut into triangles, its drawn list is mapped once
    const drawn = g.drawn
    g.drawn = Object.assign([...drawn], {
      map: (cut: (d: (typeof drawn)[number]) => unknown) => {
        counted.cuts++
        return drawn.map(cut)
      },
    }) as typeof drawn
  }
  prepare(view, g)
  expect(counted.cuts).toBe(1)
  draw(view, g)
  expect(counted.cuts).toBe(1) // the draw found prepare's triangles
})

test('prepare records a graphics kept on the GPU at the size a draw draws it, drawing nothing: the draw after only replays it', () => {
  const { view, made, drawn } = recording()
  const kept = graphics({ batchMode: 'no-batch', scaleX: 3, scaleY: 3 })
  circle(kept, 10, 10, 8)
  fill(kept, [1, 0, 0, 1])
  prepare(view, kept)
  expect(made.recordings).toBe(1) // its triangles added to it, not to a batch
  expect([drawn.flushes, drawn.replays]).toEqual([0, 0])
  draw(view, kept)
  expect(made.recordings).toBe(1)
  expect(drawn.replays).toBe(1)
})

test('prepare records a render group, drawing nothing: the draw after only replays it', () => {
  const { view, made, drawn } = recording()
  const world = group({ renderGroup: true, scaleX: 3, scaleY: 3 })
  add(world, sprite(box), life)
  const shape = graphics()
  circle(shape, 10, 10, 8)
  fill(shape, [1, 0, 0, 1])
  add(world, shape, life)
  prepare(view, world)
  expect(made.recordings).toBe(1)
  expect([drawn.quads, drawn.flushes, drawn.replays]).toEqual([2, 0, 0]) // the sprite and the circle, into the recording
  draw(view, world)
  expect([made.recordings, drawn.quads, drawn.replays]).toEqual([1, 2, 1])
})

test('what is off the target now is prepared too, culled or not', () => {
  const { view, made } = recording()
  const stage = group()
  add(stage, sprite(box, { x: 500, cullable: true }), life)
  prepare(view, stage)
  expect(made.batches).toEqual(['plain'])
})

/** A one-glyph bitmap font over `atlas`. */
function fontOver(atlas: object): BitmapFont {
  return {
    atlas,
    glyphs: { a: { rect: [0, 0, 8, 8], offset: [0, 0], advance: 8 } },
    fontSize: 16,
    lineHeight: 16,
    base: 16,
    distanceRange: 4,
    kernings: {},
    fontFamily: 'test',
    signal: life.signal,
    origin: 'drawn',
  } as unknown as BitmapFont
}

test('a level fading in from alpha 0 is prepared, and a hidden node too: their atlases are made', () => {
  const { view, made } = recording()
  const [faded, hidden] = [
    { width: 64, height: 64 },
    { width: 32, height: 32 },
  ]
  const stage = group()
  const level = group({ alpha: 0 })
  add(stage, level, life)
  add(level, bitmapText(fontOver(faded), 'a', { fill: 0xffffff }), life)
  add(
    stage,
    bitmapText(fontOver(hidden), 'a', { visible: false, fill: 0xffffff }),
    life,
  )
  prepare(view, stage)
  expect(made.textures).toEqual([faded, hidden])
})

test('nodes in a layer are prepared too: a bitmap text’s atlas and its batch', () => {
  const { view, made } = recording()
  const atlas = { width: 64, height: 64 }
  const font = fontOver(atlas)
  const stage = group()
  add(stage, bitmapText(font, 'a', { layer: 'names', fill: 0xffffff }), life)
  prepare(view, stage)
  expect(made.textures).toEqual([atlas])
  expect(made.batches).toEqual(['sdf'])
})

test("prepare compiles the shaders a draw runs nodes through: filters', screened passes, a soft mask's, a blend mode's, a hidden node's too, each after what is inside it, as a draw", () => {
  const { view, made } = recording()
  const glow = {
    ...filter({ fragment: 'glow' }),
    make: () => ({
      passes: [{ fragment: 'glow' }],
      screened: [{ fragment: 'halo' }],
      padding: 0,
    }),
  }
  const stage = group()
  const inner = group({ filters: [filter({ fragment: 'inner' })] })
  add(stage, inner, life)
  add(inner, sprite(box, { filters: [glow] }), life)
  add(inner, sprite(box, { blendMode: 'overlay' }), life)
  add(stage, sprite(box, { mask: { node: sprite(box), soft: true } }), life)
  add(
    stage,
    sprite(box, { filters: [filter({ fragment: 'off', enabled: false })] }),
    life,
  )
  add(
    stage,
    sprite(box, { visible: false, filters: [filter({ fragment: 'hidden' })] }),
    life,
  )
  prepare(view, stage)
  expect(made.shaders).toEqual([
    'glow',
    'halo',
    'overlay',
    'inner',
    'mask',
    'hidden',
  ])
})

test("prepare and prepareInSteps compile the shader of a tiling of a frame (drawn apart, by the backend's own), a faded one too; a tiling of a whole texture is batched and asks for none", () => {
  const { view, made } = recording()
  const stage = group()
  add(stage, tiling(box, { width: 40, height: 40 }), life)
  add(stage, tiling(box, { frame: [0, 0, 5, 5], width: 40 }), life)
  add(stage, tiling(box, { frame: [5, 0, 5, 5], alpha: 0 }), life)
  prepare(view, stage)
  expect(made.tilingPrograms).toBe(2)
  const steps = recording()
  const job = prepareInSteps(steps.view, stage)
  while (!job.done) job.step({ ms: 0 })
  expect(steps.made.tilingPrograms).toBe(2)
})

/** Three bitmap texts over atlases of their own, one through a filter. */
function threeTexts() {
  const atlases = [1, 2, 3].map((n) => ({ width: 8 * n, height: 8 }))
  const stage = group()
  for (const [i, atlas] of atlases.entries()) {
    const filters = i === 1 ? [filter({ fragment: 'blurred' })] : []
    add(
      stage,
      bitmapText(fontOver(atlas), 'a', { fill: 0xffffff, filters }),
      life,
    )
  }
  return { stage, atlases }
}

test('prepareInSteps makes a step of work each step with no time to spare, done once all is made, then does nothing', () => {
  const { view, made } = recording()
  const { stage, atlases } = threeTexts()
  const job = prepareInSteps(view, stage)
  const seen: { textures: number; shaders: number; done: boolean }[] = []
  for (let i = 0; i < 5; i++) {
    job.step({ ms: 0 }) // the clock is past 0 ms after every item: one item a step
    const { textures, shaders } = made
    seen.push({
      textures: textures.length,
      shaders: shaders.length,
      done: job.done,
    })
  }
  expect(seen).toEqual([
    { textures: 1, shaders: 0, done: false },
    { textures: 2, shaders: 0, done: false },
    { textures: 2, shaders: 1, done: false },
    { textures: 3, shaders: 1, done: true },
    { textures: 3, shaders: 1, done: true },
  ])
  expect(made.textures).toEqual(atlases)
})

test('prepareInSteps makes what prepare makes, in the same order', () => {
  const [whole, steps] = [recording(), recording()]
  const scene = threeTexts()
  prepare(whole.view, scene.stage)
  const job = prepareInSteps(steps.view, scene.stage)
  while (!job.done) job.step({ ms: 0 })
  expect(steps.made).toEqual(whole.made)
  expect(steps.made.textures).toEqual(scene.atlases)
})

test('prepareInSteps with time for all makes everything in one step', () => {
  const { view, made } = recording()
  const job = prepareInSteps(view, threeTexts().stage)
  job.step({ ms: 60_000 })
  expect(job.done).toBe(true)
  expect(made.textures).toHaveLength(3)
})

test('prepareInSteps throws once the renderer has ended, and on a step with no time', () => {
  const ending = new AbortController()
  const { view } = recording(ending.signal)
  const job = prepareInSteps(view, threeTexts().stage)
  expect(() => job.step({ ms: -1 })).toThrow(
    "island: prepareInSteps: step's ms is -1; give how many milliseconds a step may take, 0 or more",
  )
  ending.abort()
  expect(() => job.step({ ms: 8 })).toThrow(
    'island: prepareInSteps: the renderer has ended (its signal aborted); prepare with a renderer that is still running',
  )
})

test('graphics inside a render group are prepared as part of its recording, not in recordings of their own that its draw never replays', () => {
  const { view } = recording()
  const node = group({ renderGroup: true })
  const disc = graphics({ batchMode: 'no-batch' })
  circle(disc, 0, 0, 10)
  fill(disc, [1, 0, 0, 1])
  const smooth = smoothGraphics({ batchMode: 'no-batch' })
  circle(smooth, 0, 0, 10)
  fill(smooth, [1, 0, 0, 1])
  add(node, disc, life)
  add(node, smooth, life)
  prepare(view, node)
  expect(resourcesOf(view).recordings).toBe(2) // the group's run of plain leaves and its run of smooth ones
})
