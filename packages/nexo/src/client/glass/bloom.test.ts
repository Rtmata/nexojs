import { expect, test } from 'bun:test'
import { bloom } from './bloom'

test("pixi-filters' defaults (BloomFilter.DEFAULT_OPTIONS)", () => {
  expect(bloom()).toMatchObject({ strength: [2, 2], quality: 4, kernelSize: 5 })
})

test("the node untouched, blur's passes across and down screened over it and what is below; no padding, as pixi-filters'", () => {
  const shine = bloom()
  const plan = shine.make(shine)
  expect(plan.passes).toHaveLength(0)
  expect(plan.screened).toHaveLength(4 + 4)
  expect(plan.padding).toBe(0)
})

test('changing a field changes the next make', () => {
  const shine = bloom({ strength: 4 })
  expect(shine.strength).toEqual([4, 4])
  Object.assign(shine, { strength: [6, 0], quality: 2, kernelSize: 7 })
  const plan = shine.make(shine)
  expect(plan.screened).toHaveLength(2) // no passes down at strength 0
  expect(plan.screened![0]!.vertex).toContain('vBlurTexCoords[7]')
  const first = plan.screened![0]!.uniforms!.uStrength as number
  expect(first).toBeCloseTo(6 / Math.hypot(1, 0.5))
})
