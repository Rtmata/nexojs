import { expect, test } from 'bun:test'
import { kawaseBlur, kernelsOf } from './kawase-blur'

const offsets = (soft: ReturnType<typeof kawaseBlur>) =>
  soft.make(soft).passes.map((p) => p.uniforms!.uOffset as number[])

test("pixi-filters' defaults (KawaseBlurFilter.DEFAULT_OPTIONS)", () => {
  expect(kawaseBlur()).toMatchObject({
    strength: 4,
    quality: 3,
    kernels: null,
    pixelSize: [1, 1],
    clamp: false,
  })
})

test('kernels as pixi-filters makes them: strength, then strength / quality nearer each pass', () => {
  const [a, b, c] = kernelsOf(4, 3)
  expect(a).toBe(4)
  expect(b).toBeCloseTo(8 / 3, 10)
  expect(c).toBeCloseTo(4 / 3, 10)
  expect(kernelsOf(4, 2.6)).toHaveLength(3) // rounded
  expect(kernelsOf(0, 3)).toEqual([0])
  expect(kernelsOf(5, 0)).toEqual([5])
})

test('one pass per kernel, each reading kernel + 0.5 times pixelSize; padding the reach added up', () => {
  const soft = kawaseBlur({ kernels: [3, 1], pixelSize: [2, 1] })
  expect(offsets(soft)).toEqual([
    [7, 3.5],
    [3, 1.5],
  ])
  expect(soft.make(soft).padding).toBe(5)
  expect(kawaseBlur().make(kawaseBlur()).padding).toBe(10)
})

test('changing a field changes the next make', () => {
  const soft = kawaseBlur({ quality: 1 })
  expect(offsets(soft)).toEqual([[4.5, 4.5]])
  soft.strength = 2
  soft.pixelSize = [1, 3]
  expect(offsets(soft)).toEqual([[2.5, 7.5]])
  soft.clamp = true
  expect(soft.make(soft).passes[0]!.fragment).toContain('uInputClamp')
})

test('settings any filter takes stay on the filter', () => {
  expect(kawaseBlur({ antialias: true })).toMatchObject({ antialias: true })
})
