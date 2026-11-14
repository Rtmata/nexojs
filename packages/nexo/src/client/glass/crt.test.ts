import { expect, test } from 'bun:test'
import { crt } from './crt'

test("pixi-filters' defaults (CRTFilter.DEFAULT_OPTIONS)", () => {
  expect(crt()).toMatchObject({
    curvature: 1,
    lineWidth: 1,
    lineContrast: 0.25,
    verticalLine: false,
    noise: 0,
    noiseSize: 1,
    vignetting: 0.3,
    vignettingAlpha: 1,
    vignettingBlur: 0.3,
    seed: 0,
    time: 0,
  })
})

test("the filter's own settings are kept apart from the CRT's", () => {
  const screen = crt({ time: 2, enabled: false, resolution: 2 })
  expect(screen).toMatchObject({ time: 2, enabled: false, resolution: 2 })
})

test('the fields are packed into the uniforms of the next make; no padding', () => {
  const screen = crt()
  Object.assign(screen, { curvature: 2, lineWidth: 3, verticalLine: true })
  Object.assign(screen, { noise: 0.4, noiseSize: 2, vignetting: 0.5 })
  Object.assign(screen, { vignettingAlpha: 0.6, vignettingBlur: 0.7 })
  Object.assign(screen, { seed: 0.9, time: 1.5 })
  expect(screen.make(screen)).toMatchObject({
    passes: [
      {
        uniforms: {
          uLine: [2, 3, 0.25, 1],
          uNoise: [0.4, 2],
          uVignette: [0.5, 0.6, 0.7],
          uSeed: 0.9,
          uTime: 1.5,
        },
      },
    ],
    padding: 0,
  })
})
