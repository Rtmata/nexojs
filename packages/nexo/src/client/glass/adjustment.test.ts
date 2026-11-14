import { expect, test } from 'bun:test'
import { adjustment } from './adjustment'

test("pixi-filters' defaults (AdjustmentFilter.DEFAULT_OPTIONS): every field 1", () => {
  expect(adjustment()).toMatchObject({
    gamma: 1,
    contrast: 1,
    saturation: 1,
    brightness: 1,
    red: 1,
    green: 1,
    blue: 1,
    alpha: 1,
  })
})

test("the filter's own settings are kept apart from the adjustment's", () => {
  const look = adjustment({ gamma: 2, enabled: false, resolution: 2 })
  expect(look).toMatchObject({ gamma: 2, enabled: false, resolution: 2 })
  expect(look).not.toHaveProperty('uGamma')
})

test('the fields are packed into the uniforms of the next make; no padding', () => {
  const look = adjustment()
  Object.assign(look, { gamma: 2, contrast: 0.5, saturation: 0 })
  Object.assign(look, { brightness: 1.5, red: 0.1, green: 0.2, blue: 0.3 })
  look.alpha = 0.4
  expect(look.make(look)).toMatchObject({
    passes: [
      {
        uniforms: {
          uGamma: 2,
          uContrast: 0.5,
          uSaturation: 0,
          uBrightness: 1.5,
          uColor: [0.1, 0.2, 0.3, 0.4],
        },
      },
    ],
    padding: 0,
  })
})
