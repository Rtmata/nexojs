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
  const [a, b, c] = kernelsOf(4, 3, 'kawaseBlur')
  expect(a).toBe(4)
  expect(b).toBeCloseTo(8 / 3, 10)
  expect(c).toBeCloseTo(4 / 3, 10)
  expect(kernelsOf(4, 2.6, 'kawaseBlur')).toHaveLength(3) // rounded
  expect(kernelsOf(0, 3, 'kawaseBlur')).toEqual([0])
  expect(kernelsOf(5, 0, 'kawaseBlur')).toEqual([5])
})

test('one pass per kernel, each reading kernel + 0.5 times pixelSize; padding the reach added up, each to the next whole pixel past its read, pixelSize included (pixi-filters leaves it out and cuts the blur)', () => {
  const soft = kawaseBlur({ kernels: [3, 1], pixelSize: [2, 1] })
  expect(offsets(soft)).toEqual([
    [7, 3.5],
    [3, 1.5],
  ])
  expect(soft.make(soft).padding).toBe(
    Math.floor(3.5 * 2) + 1 + (Math.floor(1.5 * 2) + 1),
  )
  expect(kawaseBlur().make(kawaseBlur()).padding).toBe(11)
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

test('a quality that is not a finite number throws, naming the filter: it would make no passes, and no blur', () => {
  expect(() => kernelsOf(4, NaN, 'kawaseBlur')).toThrow(
    "glass: kawaseBlur's quality is NaN; write a number of passes, 1 or more",
  )
})

test('an empty kernels list throws: there would be no passes and no blur', () => {
  const soft = kawaseBlur({ kernels: [] })
  expect(() => soft.make(soft)).toThrow(
    "glass: kawaseBlur's kernels is []; write one kernel or more, or null",
  )
})

test('a pixelSize below 0 reads as far as its size above 0 (the shader reads both diagonals): the padding is the same', () => {
  const back = kawaseBlur({ kernels: [3, 1], pixelSize: [-2, 1] })
  expect(back.make(back).padding).toBe(
    Math.floor(3.5 * 2) + 1 + (Math.floor(1.5 * 2) + 1),
  )
})

test('a blur strength that is not a finite number throws, naming the filter: the padding would be NaN, and the node not drawn', () => {
  expect(() => kernelsOf(NaN, 3, 'dropShadow')).toThrow(
    "glass: dropShadow's blur strength is NaN; write a number of scene pixels",
  )
})

test('kernels given that are not finite numbers throw, naming the filter: the padding would be NaN', () => {
  const soft = kawaseBlur({ kernels: [4, NaN] })
  expect(() => soft.make(soft)).toThrow(
    "glass: kawaseBlur's kernels is [4, NaN]; write finite numbers, or null",
  )
})

test('a strength below 0 reads as far as its size above 0 (the shader reads both ways): the padding is never below 0', () => {
  const back = kawaseBlur({ strength: -2 })
  expect(back.make(back).padding).toBe(2)
})

test('a filter at a resolution below 1 reads in larger pixels: the padding covers the farther one a read between two blends in', () => {
  const soft = kawaseBlur({
    kernels: [0.5],
    pixelSize: [1, 1],
    resolution: 0.5,
  })
  expect(soft.make(soft).padding).toBe(2)
})
