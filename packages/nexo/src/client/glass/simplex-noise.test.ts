import { expect, test } from 'bun:test'
import { simplexNoise } from './simplex-noise'

test("pixi-filters' defaults (SimplexNoiseFilter.defaults)", () => {
  expect(simplexNoise()).toMatchObject({
    strength: 0.5,
    noiseScale: 10,
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
    step: -1,
  })
})

test('the fields are the uniforms of the next make; no padding', () => {
  const smoke = simplexNoise()
  Object.assign(smoke, { strength: 0.2, noiseScale: 3, step: 0.5 })
  Object.assign(smoke, { offsetX: 1, offsetY: 2, offsetZ: 3 })
  expect(smoke.make(smoke)).toMatchObject({
    passes: [
      {
        uniforms: {
          uStrength: 0.2,
          uNoiseScale: 3,
          uOffsetX: 1,
          uOffsetY: 2,
          uOffsetZ: 3,
          uStep: 0.5,
        },
      },
    ],
    padding: 0,
  })
})
