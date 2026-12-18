import { expect, test } from 'bun:test'
import { BLEND_FRAGMENTS } from '../cable/blend-modes'
import { MASK_FRAGMENT } from '../cable/mask'
import { filter } from '../glass/filter'
import { add } from '../line/tree'
import type { QuadBackend, Quad } from './backend'
import { draw } from './draw'
import { group, sprite, tiling } from './nodes'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

/** A backend that keeps the size of every target lent, every one given back, every quad drawn, and where each filter run's last pass draws. */
function recording(resolution = 1) {
  const lent: { width: number; height: number }[] = []
  const given: unknown[] = []
  const quads: Quad[] = []
  const placed: Record<string, unknown>[] = []
  const backend: QuadBackend<null> = {
    ...WITHOUT_GPU_FILTERS,
    batch: () => ({ draw: {} }),
    addQuad: (_b, _t, quad) => void quads.push(quad),
    addTriangles: () => {},
    flush: () => {},
    texture: () => ({ width: 1, height: 1 }),
    upload: () => {},
    SDF_FRAGMENT: '',
    borrow: (_p, size) => (lent.push(size), { texture: { ...size } }),
    giveBack: (_p, target) => void given.push(target),
    applyFilters: (_g, _plans, options) => {
      const { at, area, resolution, targetResolution } = options
      placed.push({ at, area, resolution, targetResolution })
    },
  }
  const view = renderer(null, { ...life, backend, resolution })
  return { view, lent, given, quads, placed }
}

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }
const shader = { fragment: 'void main() {}' }

test('a filtered sprite is drawn into a target its size plus padding, its last pass straight back where it was', () => {
  const { view, lent, placed } = recording()
  draw(
    view,
    sprite(box, { x: 20, y: 30, filters: [filter({ ...shader, padding: 4 })] }),
  )
  expect(lent).toEqual([{ width: 18, height: 18 }]) // the node: the filter draws straight into the target
  expect(placed.at(-1)).toMatchObject({ at: [16, 26], area: lent[0] })
})

test("the area is whole pixels first, then grown by the padding's whole part, as Pixi rounds it", () => {
  const { view, lent } = recording()
  const padded = filter({ ...shader, padding: 4.6 })
  draw(view, sprite(box, { x: 20.5, filters: [padded] }))
  expect(lent[0]).toEqual({ width: 19, height: 18 }) // 20 to 31, then 4 more each side; not 15.9 to 35.1 out to whole pixels, 21 wide
})

test('the whole part is taken in scene pixels, before the resolution: Pixi pads (padding | 0) * resolution', () => {
  const { view, lent } = recording(2)
  const padded = filter({ ...shader, padding: 4.6 })
  draw(view, sprite(box, { x: 20.5, filters: [padded] }))
  expect(lent[0]).toEqual({ width: 36, height: 36 }) // 41 to 61 real pixels, then 4 scene pixels (8 real) each side; not trunc(9.2) = 9
})

test('at the target’s edge, the padding still reaches past it: the filter has the same room as anywhere else', () => {
  const { view, lent, placed } = recording()
  draw(view, sprite(box, { filters: [filter({ ...shader, padding: 4 })] }))
  expect(lent[0]).toEqual({ width: 18, height: 18 }) // as at x 20, y 30: a blur here reads what is past the edge, not the edge row again
  expect(placed.at(-1)!.at).toEqual([-4, -4])
})

test("a filter's own padding adds room to a plan that has none, and a plan that needs more keeps its own", () => {
  const { view, lent } = recording()
  const ripple = {
    ...filter(shader),
    make: () => ({ passes: [shader], padding: 0 }),
  }
  ripple.padding = 10 // as Pixi's displacement example: the waves spill past the flag
  draw(view, sprite(box, { x: 20, y: 20, filters: [ripple] }))
  const reach = { ...ripple, make: () => ({ passes: [shader], padding: 6 }) }
  reach.padding = 2
  draw(view, sprite(box, { x: 20, y: 20, filters: [reach] }))
  expect([lent[0]!.width, lent[1]!.width]).toEqual([30, 22])
})

test("a filter's padding that isn't 0 or more scene pixels throws, instead of a box of NaN", () => {
  const { view } = recording()
  for (const padding of [-1, NaN, Infinity]) {
    const wrong = { ...filter(shader), padding }
    expect(() => draw(view, sprite(box, { filters: [wrong] }))).toThrow(
      `island: a filter's padding is ${padding} (enabled filter 0 of the node, from 0); write a number of scene pixels, 0 or more`,
    )
  }
})

test("a padding its make gives that isn't 0 or more scene pixels throws, saying which filter, instead of a node that isn't drawn", () => {
  const { view } = recording()
  for (const padding of [-1, NaN, Infinity]) {
    const wrong = {
      ...filter(shader),
      make: () => ({ passes: [shader], padding }),
    }
    expect(() => draw(view, sprite(box, { filters: [wrong] }))).toThrow(
      `island: a filter's make gave padding ${padding} (enabled filter 0 of the node, from 0); its make gives a number of scene pixels, 0 or more`,
    )
  }
})

test('the scene in CSS pixels: targets and padding in real ones', () => {
  const { view, lent } = recording(2)
  draw(view, sprite(box, { filters: [filter({ ...shader, padding: 1 })] }))
  expect(lent[0]).toEqual({ width: 24, height: 24 })
})

test('a disabled filter draws the node as it is: nothing lent', () => {
  const { view, lent, quads } = recording()
  draw(view, sprite(box, { filters: [filter({ ...shader, enabled: false })] }))
  expect([lent.length, quads.length]).toEqual([0, 1])
})

test('filterArea, in the node’s space, is the rectangle filtered', () => {
  const { view, lent, placed } = recording()
  const node = sprite(box, {
    x: 50,
    filters: [filter(shader)],
    filterArea: [2, 2, 4, 3],
  })
  draw(view, node)
  expect(lent[0]).toEqual({ width: 4, height: 3 })
  expect(placed.at(-1)!.at).toEqual([52, 2])
})

test('off the target, nothing is filtered or drawn; clipToViewport off lends it all', () => {
  const { view, lent } = recording()
  draw(view, sprite(box, { x: 500, filters: [filter(shader)] }))
  expect(lent).toEqual([])
  draw(
    view,
    sprite(box, {
      x: 95,
      filters: [filter({ ...shader, clipToViewport: false })],
    }),
  )
  expect(lent[0]).toEqual({ width: 10, height: 10 })
})

test('a group measures all it holds; a filtered child inside adds its padding to its own box alone', () => {
  const { view, lent } = recording()
  const stage = group({ filters: [filter(shader)] })
  add(stage, sprite(box, { x: 10, y: 10 }), life)
  add(
    stage,
    sprite(box, { x: 30, y: 10, filters: [filter({ ...shader, padding: 2 })] }),
    life,
  )
  draw(view, stage)
  expect(lent[0]).toEqual({ width: 32, height: 14 }) // 10 to 42 across (the first sprite's left isn't moved out by its sibling's padding), 8 to 22 down
})

test("a filter's resolution below the renderer's makes it work smaller, its last pass drawn over the whole area at the target's", () => {
  const { view, lent, placed } = recording(2)
  draw(view, sprite(box, { filters: [filter({ ...shader, resolution: 1 })] }))
  expect(lent[0]).toEqual({ width: 10, height: 10 }) // 20 × 20 real pixels, at half
  expect(placed.at(-1)).toEqual({
    ...{ at: [0, 0], area: { width: 10, height: 10 } },
    ...{ resolution: 1, targetResolution: 2 }, // 10 units of 1 real pixel in, 10 of 2 out
  })
})

test("make is called on every draw: a filter's fields change what it draws", () => {
  const { view, lent } = recording()
  const wave = filter({ ...shader, padding: 1 })
  const node = sprite(box, { x: 20, y: 20, filters: [wave] })
  draw(view, node)
  wave.padding = 5
  draw(view, node)
  expect([lent[0]!.width, lent[1]!.width]).toEqual([12, 20])
})

test("a uniform set both in a filter's uniforms and by its plan or a pass throws, instead of the pass winning in silence", () => {
  const { view } = recording()
  const pass = { ...shader, uniforms: { uAlpha: 1 } }
  const twice = filter({ passes: [pass, pass], uniforms: { uAlpha: 0.5 } })
  const off = filter({ ...shader, enabled: false })
  expect(() => draw(view, sprite(box, { filters: [off, twice] }))).toThrow(
    "island: uAlpha is set both in a filter's uniforms and by its pass 0 (enabled filter 0 of the node, from 0); set it in one place: for a glass filter, change the field it makes uAlpha from",
  )
  const planned = { ...filter(shader), uniforms: { uAmount: 1 } }
  const made = {
    ...planned,
    make: () => ({ ...twice.make(twice), uniforms: { uAmount: 2 } }),
  }
  expect(() => draw(view, sprite(box, { filters: [made] }))).toThrow(
    "island: uAmount is set both in a filter's uniforms and by its plan",
  )
  const sprites = filter({
    passes: [{ ...shader, spriteRotations: { uTurn: {} } }],
    uniforms: { uTurn: 0 },
  })
  expect(() => draw(view, sprite(box, { filters: [sprites] }))).toThrow(
    'uTurn is set both',
  )
  const apart = filter({ passes: [pass], uniforms: { uOther: 1 } })
  expect(() => draw(view, sprite(box, { filters: [apart] }))).not.toThrow()
})

test("a sprite's turn on the screen is its parents' and its own, sizes out", () => {
  const plans: any[] = []
  const { view } = recording()
  const backend = (view as any).backend
  backend.applyFilters = (_g: unknown, given: any[]) =>
    void plans.push(...given)
  const map = sprite(box, { rotation: Math.PI / 4, scaleX: 3 })
  const pass = { fragment: 'F', spriteRotations: { uRotation: map } }
  const turned = group({
    x: 50,
    y: 50,
    rotation: Math.PI / 4,
    filters: [filter({ passes: [pass] })],
  })
  add(turned, sprite(box), life) // something to draw, or nothing is filtered
  draw(view, turned)
  const turn = plans[0].passes[0].uniforms.uRotation as number[]
  ;[0, 1, -1, 0].forEach((v, i) => expect(turn[i]!).toBeCloseTo(v, 12))
})

test("a slanted sprite's turn is each axis's own: the x axis as it is, the y axis leaning", () => {
  const plans: any[] = []
  const { view } = recording()
  const backend = (view as any).backend
  backend.applyFilters = (_g: unknown, given: any[]) =>
    void plans.push(...given)
  const map = sprite(box, { skewX: Math.PI / 6, scaleY: 2 })
  const pass = { fragment: 'F', spriteRotations: { uRotation: map } }
  const filtered = group({ filters: [filter({ passes: [pass] })] })
  add(filtered, sprite(box), life)
  draw(view, filtered)
  const turn = plans[0].passes[0].uniforms.uRotation as number[]
  ;[1, 0, 0.5, Math.sqrt(3) / 2].forEach((v, i) =>
    expect(turn[i]!).toBeCloseTo(v, 12),
  )
})

test("a sprite's matrix reads its frame where its corners do: a quarter-turned frame's, turned", () => {
  const plans: any[] = []
  const { view } = recording()
  const backend = (view as any).backend
  backend.applyFilters = (_g: unknown, given: any[]) =>
    void plans.push(...given)
  // the frame (16, 8, 16, 8) of a 64 × 32 sheet, lying on its side: 8 × 16 upright
  const sheet = { width: 64, height: 32 }
  const map = sprite(sheet, { frame: [16, 8, 16, 8, 0, 0, 8, 16, 2] })
  const pass = { fragment: 'F', spriteMatrices: { uFilterMatrix: map } }
  const filtered = group({ filters: [filter({ passes: [pass] })] })
  add(filtered, sprite({ width: 8, height: 16 }), life) // the area: the map's own box
  draw(view, filtered)
  const [a, b, , c, d, , tx, ty] = plans[0].passes[0].uniforms
    .uFilterMatrix as number[]
  // the filter's corners onto the texture, in its pixels: as the sprite's top-left, top-right and bottom-left read it
  const at = (s: number, t: number) => [
    (a! * s + c! * t + tx!) * 64,
    (b! * s + d! * t + ty!) * 32,
  ]
  expect([at(0, 0), at(1, 0), at(0, 1)]).toEqual([
    [32, 8],
    [32, 16],
    [16, 8],
  ])
})

/** A recording backend that also keeps every copy, every plan run, and the blend of every flush and every run's last pass, in order. */
function recordingAll(resolution = 1) {
  const made = recording(resolution)
  const copies: unknown[] = []
  const plans: any[][] = []
  const blends: unknown[] = []
  Object.assign((made.view as any).backend, {
    copyToTexture: (_g: unknown, options: { rect: unknown }) =>
      void copies.push(options.rect),
    applyFilters: (_g: unknown, given: any[], options: { blend?: string }) => {
      plans.push(given)
      blends.push(options.blend ?? 'normal')
    },
    flush: (batch: { draw: { blend?: string } }) =>
      void blends.push(batch.draw.blend),
  })
  return { ...made, copies, plans, blends }
}

test('an advanced blend mode draws the node alone, copies what is below it, and mixes them in a pass of its own', () => {
  const { view, lent, copies, plans, blends } = recordingAll()
  draw(view, sprite(box, { x: 20, y: 30, blendMode: 'overlay' }))
  expect(lent).toEqual([box, box]) // the node, the backdrop: the two mixed straight into the target
  expect(copies).toEqual([{ x: 20, y: 30, width: 10, height: 10 }])
  const [pass] = plans[0]![0].passes
  expect(pass.fragment).toBe(BLEND_FRAGMENTS.overlay)
  expect(Object.keys(pass.samplers)).toEqual(['uBackTexture'])
  expect(blends.at(-1)).toBe('none') // already mixed with what it covers: it replaces it
})

test('a basic blend mode needs no copy: the GPU mixes it as it draws', () => {
  const { view, lent, copies } = recordingAll()
  draw(view, sprite(box, { blendMode: 'multiply' }))
  expect([lent, copies]).toEqual([[], []])
})

test('a group in an advanced mode is mixed as one picture: what it holds is drawn normally inside', () => {
  const { view, copies, blends } = recordingAll()
  const stage = group({ blendMode: 'difference' })
  add(stage, sprite(box), life)
  add(stage, sprite(box, { x: 5 }), life)
  draw(view, stage)
  expect(copies).toEqual([{ x: 0, y: 0, width: 15, height: 10 }])
  expect(blends).toEqual(['normal', 'none'])
})

test('the blend mode comes after the filters; a filter with backdrop reads it as uBackTexture, one without does not', () => {
  const { view, plans } = recordingAll()
  const reads = filter({ ...shader, backdrop: true })
  draw(
    view,
    sprite(box, { blendMode: 'hue', filters: [filter(shader), reads] }),
  )
  const [plain, reading, mode] = plans[0]!
  expect(plain.passes[0].samplers).toBeUndefined()
  expect(Object.keys(reading.passes[0].samplers)).toEqual(['uBackTexture'])
  expect(mode.passes[0].fragment).toBe(BLEND_FRAGMENTS.hue)
})

test('a filter with backdrop alone copies it, and mixes as the node does', () => {
  const { view, copies, blends } = recordingAll()
  draw(view, sprite(box, { filters: [filter({ ...shader, backdrop: true })] }))
  expect([copies.length, blends.at(-1)]).toEqual([1, 'normal'])
})

test("reading the backdrop at a filter resolution below the renderer's throws: a copy doesn't scale", () => {
  const { view } = recordingAll(2)
  const small = filter({ ...shader, resolution: 1 })
  const node = sprite(box, { blendMode: 'overlay', filters: [small] })
  expect(() => draw(view, node)).toThrow(
    /island: a node that reads what is below it/,
  )
})

test('a soft mask draws the node and the mask each into a lent target, then keeps the node by the mask in a pass', () => {
  const { view, lent, plans, blends } = recordingAll()
  const fade = sprite(box)
  draw(view, sprite(box, { x: 20, y: 30, mask: { node: fade, soft: true } }))
  expect(lent).toEqual([box, box]) // the node, the mask: the node kept by the mask straight into the target
  const [pass] = plans[0]![0].passes
  expect(pass.fragment).toBe(MASK_FRAGMENT)
  expect(Object.keys(pass.samplers)).toEqual(['uMaskTexture'])
  expect(pass.uniforms).toEqual({ uChannel: 1, uInverse: 0 }) // alpha by default
  expect(blends).toEqual(['normal', 'normal', 'normal']) // node, mask, the result drawn in as the node
})

test('a shape mask borrows nothing: it is the stencil', () => {
  const { view, lent } = recordingAll()
  draw(view, sprite(box, { mask: { node: sprite(box) } }))
  expect(lent).toEqual([])
})

test("a soft mask's channel and inverse reach its pass; it comes after the filters and before the blend mode", () => {
  const { view, plans } = recordingAll()
  const mask = {
    node: sprite(box),
    soft: true,
    channel: 'red',
    inverse: true,
  } as const
  draw(
    view,
    sprite(box, { blendMode: 'overlay', filters: [filter(shader)], mask }),
  )
  const [own, kept, mode] = plans[0]!
  expect(own.passes[0].fragment).toBe(shader.fragment)
  expect(kept.passes[0].uniforms).toEqual({ uChannel: 0, uInverse: 1 })
  expect(mode.passes[0].fragment).toBe(BLEND_FRAGMENTS.overlay)
})

test("a soft mask's channel 'luminance' reaches its pass as 2; one it doesn't know throws", () => {
  const { view, plans } = recordingAll()
  const masked = (channel: any) =>
    sprite(box, { mask: { node: sprite(box), soft: true, channel } })
  draw(view, masked('luminance'))
  expect(plans[0]![0].passes[0].uniforms).toEqual({ uChannel: 2, uInverse: 0 })
  expect(() => draw(view, masked('green'))).toThrow(
    "island: a soft mask's channel is green; it's 'alpha', 'luminance' or 'red'",
  )
})

test('the area is the masked node’s: a bigger soft mask doesn’t grow it', () => {
  const { view, lent } = recordingAll()
  const big = sprite({ width: 80, height: 80 })
  draw(view, sprite(box, { x: 5, y: 5, mask: { node: big, soft: true } }))
  expect(lent[1]).toEqual(box)
})

test("a node's picture is antialiased as Pixi decides: unless a filter says false, or inherits a sharp surface", () => {
  const asked = (surface: boolean, ...settings: (boolean | 'inherit')[]) => {
    const antialiased: (boolean | undefined)[] = []
    const backend: QuadBackend<null> = {
      ...WITHOUT_GPU_FILTERS,
      batch: () => ({ draw: {} }),
      addQuad: () => {},
      addTriangles: () => {},
      flush: () => {},
      texture: () => ({ width: 1, height: 1 }),
      upload: () => {},
      SDF_FRAGMENT: '',
      targetAntialias: () => surface,
      borrow: (_p, size, options) => (
        antialiased.push(options?.antialias),
        { texture: { ...size } }
      ),
    }
    const view = renderer(null, { ...life, backend })
    const filters = settings.map((antialias) =>
      filter({ ...shader, antialias }),
    )
    draw(view, sprite(box, { filters }))
    return antialiased[0]
  }
  expect([asked(true, 'inherit'), asked(false, 'inherit')]).toEqual([
    true,
    false,
  ])
  expect([asked(false, true), asked(true, true, false)]).toEqual([true, false])
  expect(asked(false, true, 'inherit')).toBe(false) // Pixi: an inherit on a sharp surface turns it off too
  expect(asked(true, true, 'inherit')).toBe(true)
})

test("a filter's screened passes run from what it receives, and are laid over the drawn node in screen mode, whatever its place", () => {
  const { view, plans, blends } = recordingAll()
  const halo = { ...shader, uniforms: { uHalo: 1 } }
  const glowing = {
    ...filter({ ...shader, uniforms: { uSeen: 1 } }),
    make: () => ({ passes: [], screened: [halo], padding: 0 }),
  }
  const before = filter({ fragment: 'BEFORE' })
  const after = filter({ fragment: 'AFTER' })
  draw(view, sprite(box, { filters: [before, glowing, after] }))
  const fragments = (run: any[]) =>
    run.flatMap((plan) => plan.passes.map((p: any) => p.fragment))
  expect(plans.map(fragments)).toEqual([
    ['BEFORE'], // what the glowing filter receives
    ['AFTER'], // the node goes on, the glowing filter's own passes none
    [shader.fragment], // its screened pass, from what the glowing filter received
  ])
  expect(plans[2]![0].uniforms).toEqual({ uSeen: 1 }) // the plan's uniforms reach the screened passes
  expect(blends.slice(-2)).toEqual(['normal', 'screen']) // the node, then its light over it
})

test("a uniform set both in a filter's uniforms and by a screened pass throws", () => {
  const { view } = recording()
  const glowing = {
    ...filter({ ...shader, uniforms: { uHalo: 0 } }),
    make: () => ({
      passes: [],
      screened: [{ ...shader, uniforms: { uHalo: 1 } }],
      padding: 0,
    }),
  }
  expect(() => draw(view, sprite(box, { filters: [glowing] }))).toThrow(
    "uHalo is set both in a filter's uniforms and by its screened pass 0",
  )
})

test('a node drawn apart that is set up wrong throws before it borrows a target: every frame it throws, nothing is left lent', () => {
  const { view, lent, given } = recording(2)
  const small = filter({ ...shader, resolution: 1 })
  const reads = sprite(box, { blendMode: 'overlay', filters: [small] })
  expect(() => draw(view, reads)).toThrow(
    /island: a node that reads what is below it/,
  )
  const mask = { node: sprite(box), soft: true, channel: 'green' as any }
  expect(() => draw(view, sprite(box, { mask }))).toThrow(
    "island: a soft mask's channel is green",
  )
  expect(given).toHaveLength(lent.length)
})

test('a child that throws while a node drawn apart draws it gives back what the node borrowed', () => {
  const { view, lent, given } = recording()
  const clamped = { width: 4, height: 4, wrapS: 'clamp', wrapT: 'clamp' } // a whole texture not made to repeat: its tiling throws when drawn
  const area = [0, 0, 10, 10] as const // nothing measured: the throw comes from the drawing
  const filteredGroup = group({ filterArea: area, filters: [filter(shader)] })
  add(filteredGroup, tiling(clamped), life)
  expect(() => draw(view, filteredGroup)).toThrow('island: tiling')
  const softMasked = sprite(box, {
    filterArea: area,
    mask: { node: tiling(clamped), soft: true },
  })
  expect(() => draw(view, softMasked)).toThrow('island: tiling')
  expect(lent).toHaveLength(3) // the group's picture; the sprite's and its mask's
  expect(given).toHaveLength(3)
})
