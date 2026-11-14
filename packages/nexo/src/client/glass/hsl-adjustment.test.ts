import { expect, test } from 'bun:test'
import { hslAdjustment } from './hsl-adjustment'

test("pixi-filters' defaults (HslAdjustmentFilter.DEFAULT_OPTIONS)", () => {
  expect(hslAdjustment()).toMatchObject({
    hue: 0,
    saturation: 0,
    lightness: 0,
    colorize: false,
    alpha: 1,
  })
})

test('the fields are packed into the next make, the hue in radians; no padding', () => {
  const shift = hslAdjustment({ resolution: 0.5 })
  Object.assign(shift, { hue: 90, saturation: 0.5, lightness: -0.25 })
  Object.assign(shift, { colorize: true, alpha: 0.75 })
  const plan = shift.make(shift)
  const uniforms = plan.passes[0]!.uniforms!
  expect((uniforms.uHsl as number[])[0]).toBeCloseTo(Math.PI / 2, 10)
  expect(uniforms).toMatchObject({
    uHsl: [expect.any(Number), 0.5, -0.25],
    uColorize: 1,
    uAlpha: 0.75,
  })
  expect([plan.padding, shift.resolution]).toEqual([0, 0.5])
})
