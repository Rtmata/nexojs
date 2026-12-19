import { expect, test } from 'bun:test'
import { dropShadow } from './drop-shadow'

test("pixi-filters' defaults (DropShadowFilter.DEFAULT_OPTIONS)", () => {
  expect(dropShadow()).toMatchObject({
    offset: [4, 4],
    color: 0,
    alpha: 0.5,
    shadowOnly: false,
    blur: 2,
    quality: 3,
    kernels: null,
    pixelSize: [1, 1],
  })
})

test('the shadow pass, then one Kawase pass per kernel; padding as pixi-filters works it out', () => {
  const shadow = dropShadow({ shadowOnly: true, color: 0xff8000, alpha: 0.25 })
  const plan = shadow.make(shadow)
  expect(plan.passes).toHaveLength(4)
  expect(plan.passes[0]!.uniforms).toEqual({
    uOffset: [4, 4],
    uColor: [1, 128 / 255, 0],
    uAlpha: 0.25,
  })
  expect(plan.passes[1]!.uniforms).toEqual({ uOffset: [2.5, 2.5] })
  expect(plan.padding).toBe(4 + 2 * 2 + 3 * 4)
})

test("changing a field changes the next make; with kernels given, the blur part of the padding is their passes' reach, times pixelSize (pixi-filters leaves it out and cuts the shadow)", () => {
  const shadow = dropShadow({ shadowOnly: true })
  shadow.offset = [-10, 3]
  shadow.kernels = [6, 2]
  shadow.pixelSize = [2, 2]
  const plan = shadow.make(shadow)
  expect(plan.passes[0]!.uniforms!.uOffset).toEqual([-10, 3])
  expect(plan.passes.slice(1).map((p) => p.uniforms!.uOffset)).toEqual([
    [13, 13],
    [5, 5],
  ])
  expect(plan.padding).toBe(10 + (6.5 * 2 + 1) + (2.5 * 2 + 1))
})

test("kernels given are padded by their passes' reach added up, as kawaseBlur's: four passes of 10 reach 44 (each to the next whole pixel)", () => {
  const shadow = dropShadow({ kernels: [10, 10, 10, 10], offset: [0, 0] })
  expect(shadow.make(shadow).padding).toBe(4 * (Math.floor(10.5) + 1))
})

test("without kernels given, a strong blur in many passes is padded by its passes' reach where that is more than pixi-filters' formula", () => {
  const shadow = dropShadow({ blur: 40, quality: 5, offset: [0, 0] }) // kernels 40, 32, 24, 16, 8
  expect(shadow.make(shadow).padding).toBe(41 + 33 + 25 + 17 + 9)
})

test("by default the node is drawn over its shadow, read as uFilterInput, as pixi-filters' base pass", () => {
  const shadow = dropShadow()
  const passes = shadow.make(shadow).passes
  expect(passes).toHaveLength(1 + 3 + 1)
  expect(passes.at(-1)!.fragment).toContain('uniform sampler2D uFilterInput;')
  shadow.shadowOnly = true
  expect(shadow.make(shadow).passes).toHaveLength(1 + 3)
})

test('an empty kernels list throws: there would be no blur and no padding to work out', () => {
  const shadow = dropShadow({ kernels: [] })
  expect(() => shadow.make(shadow)).toThrow(
    "glass: dropShadow's kernels is []; write one kernel or more, or null",
  )
})

test('a pixelSize below 0 reads as far as its size above 0: the padding is the same', () => {
  const shadow = dropShadow({ shadowOnly: true, offset: [-10, 3] })
  shadow.kernels = [6, 2]
  shadow.pixelSize = [-2, -2]
  expect(shadow.make(shadow).padding).toBe(10 + (6.5 * 2 + 1) + (2.5 * 2 + 1))
})

test('a blur below 0 throws, naming the field, instead of a padding below 0; a kernel below 0 reaches |kernel + 0.5|, as the shader reads it', () => {
  const shadow = dropShadow({ blur: -10 })
  expect(() => shadow.make(shadow)).toThrow(
    "glass: dropShadow's blur is -10; write a number of scene pixels, 0 or more",
  )
  const kept = dropShadow({ kernels: [-6], offset: [0, 0] })
  expect(kept.make(kept).padding).toBe(Math.ceil(5.5))
})

test('each pass reads between two pixels, so it reaches the next whole one: [4, 4] pads 10, not 9', () => {
  const shadow = dropShadow({ kernels: [4, 4], offset: [0, 0] })
  expect(shadow.make(shadow).padding).toBe(10)
})

test('a fractional offset is rounded up with the blur, not dropped: the shadow is never cut at the edge', () => {
  const shadow = dropShadow({ kernels: [5.5], offset: [2.5, 0] })
  expect(shadow.make(shadow).padding).toBe(Math.ceil(2.5 + 7))
})
