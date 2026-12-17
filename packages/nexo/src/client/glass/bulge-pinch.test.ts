import { expect, test } from 'bun:test'
import { bulgePinch } from './bulge-pinch'

test("pixi-filters' defaults: the middle of the area (center null), radius 100, strength 1", () => {
  expect(bulgePinch()).toMatchObject({
    center: null,
    radius: 100,
    strength: 1,
  })
  const lens = bulgePinch()
  expect(lens.make(lens).passes[0]!.uniforms).toMatchObject({ uAtMiddle: 1 })
})

test('a number is the centre both ways', () => {
  expect(bulgePinch({ center: 20 }).center).toEqual([20, 20])
  expect(bulgePinch({ center: [10, 90] }).center).toEqual([10, 90])
})

test('the fields are the uniforms of the next make; no padding', () => {
  const lens = bulgePinch()
  Object.assign(lens, { center: [25, 75], radius: 30, strength: -0.5 })
  expect(lens.make(lens)).toMatchObject({
    passes: [
      {
        uniforms: {
          uCenter: [25, 75],
          uAtMiddle: 0,
          uRadius: 30,
          uStrength: -0.5,
        },
      },
    ],
    padding: 0,
  })
})
