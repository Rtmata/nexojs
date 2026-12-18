import { expect, test } from 'bun:test'
import { outline } from './outline'

test("pixi-filters' defaults (OutlineFilter.DEFAULT_OPTIONS)", () => {
  expect(outline()).toMatchObject({
    thickness: 1,
    color: 0,
    alpha: 1,
    quality: 0.1,
    knockout: false,
  })
})

test('the padding is the thickness, as the setter of Pixi makes it', () => {
  const edge = outline({ thickness: 4 })
  expect(edge.make(edge).padding).toBe(4)
  edge.thickness = 7
  expect(edge.make(edge).padding).toBe(7)
})

test('the uniforms of the next make: colour as 0-1 channels, knockout as 1', () => {
  const edge = outline()
  Object.assign(edge, { color: 0xff8000, alpha: 0.5, knockout: true })
  expect(edge.make(edge).passes[0]!.uniforms).toEqual({
    uThickness: 1,
    uColor: [1, 128 / 255, 0],
    uAlpha: 0.5,
    uKnockout: 1,
  })
})

test("the quality is Pixi's angle step, written into the shader", () => {
  const edge = outline()
  expect(edge.make(edge).passes[0]!.fragment).toContain(
    'ANGLE_STEP = 0.6283185', // 2π / (0.1 × 100)
  )
  edge.quality = 0
  expect(edge.make(edge).passes[0]!.fragment).toContain(
    'ANGLE_STEP = 6.2831853', // at least one sample
  )
})

test('a thickness below 0 or not finite throws on the next make, naming the field, instead of a padding below 0', () => {
  for (const thickness of [-1, NaN]) {
    const edge = outline({ thickness })
    expect(() => edge.make(edge)).toThrow(
      `glass: outline's thickness is ${thickness}; write a number of scene pixels, 0 or more`,
    )
  }
})
