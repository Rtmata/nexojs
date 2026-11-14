import { expect, test } from 'bun:test'
import { shockwave } from './shockwave'

test("pixi-filters' defaults (ShockwaveFilter.DEFAULT_OPTIONS, time 0)", () => {
  expect(shockwave()).toMatchObject({
    center: [0, 0],
    speed: 500,
    amplitude: 30,
    wavelength: 160,
    brightness: 1,
    radius: -1,
    time: 0,
  })
})

test('the ring is packed into uWave on the next make; no padding', () => {
  const blast = shockwave()
  Object.assign(blast, { center: [10, 20], speed: 100, time: 0.5 })
  Object.assign(blast, { amplitude: 5, wavelength: 40, brightness: 2 })
  blast.radius = 90
  expect(blast.make(blast)).toMatchObject({
    passes: [
      {
        uniforms: {
          uCenter: [10, 20],
          uTime: 0.5,
          uSpeed: 100,
          uWave: [5, 40, 2, 90],
        },
      },
    ],
    padding: 0,
  })
})
