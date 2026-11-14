import { expect, test } from 'bun:test'
import { reflection } from './reflection'

test("pixi-filters' defaults (ReflectionFilter.DEFAULT_OPTIONS)", () => {
  expect(reflection()).toMatchObject({
    mirror: true,
    boundary: 0.5,
    amplitude: [0, 20],
    waveLength: [30, 100],
    alpha: [1, 1],
    time: 0,
  })
})

test('the fields are the uniforms of the next make; no padding', () => {
  const lake = reflection()
  Object.assign(lake, { mirror: false, boundary: 0.7, time: 2 })
  Object.assign(lake, { amplitude: [1, 5], waveLength: [10, 20] })
  lake.alpha = [1, 0.5]
  expect(lake.make(lake)).toMatchObject({
    passes: [
      {
        uniforms: {
          uMirror: 0,
          uBoundary: 0.7,
          uAmplitude: [1, 5],
          uWavelength: [10, 20],
          uAlpha: [1, 0.5],
          uTime: 2,
        },
      },
    ],
    padding: 0,
  })
})
