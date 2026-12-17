import { expect, test } from 'bun:test'
import { advancedBloom } from './advanced-bloom'

test("pixi-filters' defaults (AdvancedBloomFilter.DEFAULT_OPTIONS)", () => {
  expect(advancedBloom()).toMatchObject({
    threshold: 0.5,
    bloomScale: 1,
    brightness: 1,
    blur: 8,
    quality: 4,
    kernels: null,
    pixelSize: [1, 1],
  })
})

test('the bright parts, one Kawase pass per kernel, then the combine reading uFilterInput; no padding', () => {
  const neon = advancedBloom()
  const plan = neon.make(neon)
  expect(plan.passes).toHaveLength(1 + 4 + 1)
  expect(plan.passes[0]!.uniforms).toEqual({ uThreshold: 0.5 })
  expect(plan.passes[1]!.uniforms).toEqual({ uOffset: [8.5, 8.5] })
  expect(plan.passes.at(-1)!.uniforms).toEqual({
    uBloomScale: 1,
    uBrightness: 1,
  })
  expect(plan.passes.at(-1)!.fragment).toContain(
    'uniform sampler2D uFilterInput;',
  )
  expect(plan.padding).toBe(0)
})

test('changing a field changes the next make', () => {
  const neon = advancedBloom()
  Object.assign(neon, { threshold: 0.8, bloomScale: 2, brightness: 0.5 })
  Object.assign(neon, { kernels: [3, 1], pixelSize: [2, 1] })
  const plan = neon.make(neon)
  expect(plan.passes[0]!.uniforms).toEqual({ uThreshold: 0.8 })
  expect(plan.passes.slice(1, -1).map((p) => p.uniforms!.uOffset)).toEqual([
    [7, 3.5],
    [3, 1.5],
  ])
  expect(plan.passes.at(-1)!.uniforms).toEqual({
    uBloomScale: 2,
    uBrightness: 0.5,
  })
})

test('an empty kernels list throws: there would be no blur and no bloom', () => {
  const neon = advancedBloom({ kernels: [] })
  expect(() => neon.make(neon)).toThrow(
    "glass: advancedBloom's kernels is []; write one kernel or more, or null",
  )
})
