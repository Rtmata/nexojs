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

test('the fields are the uniforms of the next make, the direction in radians; no padding', () => {
  const broken = glitch()
  Object.assign(broken, { offset: 50, direction: 180, fillMode: 'mirror' })
  Object.assign(broken, { seed: 0.5, red: [2, 0], blue: [-2, 1] })
  Object.assign(broken, { sizes: [0.5, 0.5], offsets: [1, -1], slices: 2 })
  const plan = broken.make(broken)
  expect(plan.passes[0]!.fragment).toContain('const int SLICES = 2;')
  expect(plan.passes[0]!.uniforms).toEqual({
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

test('a new slice count needs refreshGlitch: make throws until then', () => {
  const broken = glitch()
  broken.slices = 9
  expect(() => broken.make(broken)).toThrow(
    'glass: glitch has slices 9 but 5 sizes and 5 offsets',
  )
  refreshGlitch(broken)
  expect(broken.make(broken).passes[0]!.fragment).toContain('SLICES = 9;')
})

test('shuffleGlitch reorders the sizes, keeping them', () => {
  const broken = glitch({ slices: 6 })
  const before = [...broken.sizes].sort()
  shuffleGlitch(broken)
  expect([...broken.sizes].sort()).toEqual(before)
})
