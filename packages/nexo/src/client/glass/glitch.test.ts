import { expect, test } from 'bun:test'
import { glitch, refreshGlitch, shuffleGlitch } from './glitch'

test("pixi-filters' defaults (GlitchFilter.defaults)", () => {
  expect(glitch()).toMatchObject({
    slices: 5,
    offset: 100,
    direction: 0,
    fillMode: 'transparent',
    average: false,
    seed: 0,
    red: [0, 0],
    green: [0, 0],
    blue: [0, 0],
    minSize: 8,
    sampleSize: 512,
  })
})

test('it starts with random slices: one size and one offset each, the sizes adding up to 1', () => {
  for (const average of [false, true]) {
    const broken = glitch({ slices: 7, average })
    expect(broken.sizes).toHaveLength(7)
    expect(broken.sizes.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10)
    expect(broken.offsets.every((o) => o >= -1 && o <= 1)).toBe(true)
  }
})

test('the fields are the uniforms of the next make; no padding', () => {
  const broken = glitch()
  Object.assign(broken, { offset: 50, direction: Math.PI, fillMode: 'mirror' })
  Object.assign(broken, { seed: 0.5, red: [2, 0], blue: [-2, 1] })
  Object.assign(broken, { sizes: [0.5, 0.5], offsets: [1, -1], slices: 2 })
  const plan = broken.make(broken)
  expect(plan.passes[0]!.fragment).toContain('const int ROOM = 2;')
  expect(plan.passes[0]!.uniforms).toEqual({
    uSlices: 2,
    uSizes: [0.5, 0.5],
    uOffsets: [1, -1],
    uSeed: 0.5,
    uFillMode: 4,
    uOffset: 50,
    uDirection: Math.PI,
    uRed: [2, 0],
    uGreen: [0, 0],
    uBlue: [-2, 1],
  })
  expect(plan.padding).toBe(0)
})

test('make changes nothing: a new slice count throws until refreshGlitch gives it its slices', () => {
  const broken = glitch()
  broken.slices = 9
  expect(() => broken.make(broken)).toThrow(
    'glass: glitch has 9 slices but 5 sizes and 5 offsets; call refreshGlitch(filter) after changing slices',
  )
  refreshGlitch(broken)
  const kept = [...broken.sizes]
  const uniforms = broken.make(broken).passes[0]!.uniforms!
  expect(uniforms.uSlices).toBe(9)
  expect(broken.sizes).toEqual(kept) // make read them, never wrote them
})

test('the arrays are sized to the next power of two, the rest zeros: few shaders for many counts', () => {
  const broken = glitch()
  const shaders = new Set<string>()
  for (let slices = 1; slices <= 64; slices++) {
    broken.slices = slices
    refreshGlitch(broken)
    const pass = broken.make(broken).passes[0]!
    shaders.add(pass.fragment)
    const sizes = pass.uniforms!.uSizes as number[]
    expect(sizes).toHaveLength(2 ** Math.ceil(Math.log2(slices)))
    expect(sizes.slice(slices).every((s) => s === 0)).toBe(true)
  }
  expect(shaders.size).toBe(7) // 1, 2, 4, 8, 16, 32, 64
  broken.slices = 9
  refreshGlitch(broken)
  expect(broken.make(broken).passes[0]!.fragment).toContain('ROOM = 16;')
})

test('slices that are not a whole number from 1 to 64 throw', () => {
  const broken = glitch()
  for (const slices of [0, 2.5, NaN, 65]) {
    broken.slices = slices
    expect(() => broken.make(broken)).toThrow(
      `glass: glitch's slices is ${slices}; write a whole number, 1 to 64`,
    )
  }
})

test('past 64 slices, or Infinity, throws before any slice is made: the shader would not link, the loop would not end', () => {
  expect(() => glitch({ slices: 65 })).toThrow("glitch's slices is 65")
  const broken = glitch()
  broken.slices = Infinity
  expect(() => refreshGlitch(broken)).toThrow("glitch's slices is Infinity")
})

test('shuffleGlitch reorders the sizes, keeping them', () => {
  const broken = glitch({ slices: 6 })
  const before = [...broken.sizes].sort()
  shuffleGlitch(broken)
  expect([...broken.sizes].sort()).toEqual(before)
})

test("a fillMode it doesn't know throws on the next make, naming the filter and the modes", () => {
  const broken = glitch()
  broken.fillMode = 'wrap' as never
  expect(() => broken.make(broken)).toThrow(
    "glass: glitch's fillMode is 'wrap'; write 'transparent', 'original', 'loop', 'clamp' or 'mirror'",
  )
})
