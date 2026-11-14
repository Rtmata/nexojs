import { expect, test } from 'bun:test'
import { bulgePinch } from './bulge-pinch'

test("pixi-filters' defaults (BulgePinchFilter.DEFAULT_OPTIONS): the middle, radius 100, strength 1", () => {
  expect(bulgePinch()).toMatchObject({
    center: [0.5, 0.5],
    radius: 100,
    strength: 1,
  })
})

test('a number is the centre both ways', () => {
  expect(bulgePinch({ center: 0.2 }).center).toEqual([0.2, 0.2])
  expect(bulgePinch({ center: [0.1, 0.9] }).center).toEqual([0.1, 0.9])
})

test('the fields are the uniforms of the next make; no padding', () => {
  const lens = bulgePinch()
  Object.assign(lens, { center: [0.25, 0.75], radius: 30, strength: -0.5 })
  expect(lens.make(lens)).toMatchObject({
    passes: [
      { uniforms: { uCenter: [0.25, 0.75], uRadius: 30, uStrength: -0.5 } },
    ],
    padding: 0,
  })
})
