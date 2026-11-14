import { expect, test } from 'bun:test'
import { fxaa } from './fxaa'

test("one pass with its own vertex, as Pixi's FXAAFilter; no padding", () => {
  const smooth = fxaa()
  const { passes, padding } = smooth.make(smooth)
  expect(padding).toBe(0)
  expect(passes).toHaveLength(1)
  expect(passes[0]!.vertex).toContain('v_rgbNW')
})

test('it takes the settings any filter takes', () => {
  expect(fxaa({ enabled: false, resolution: 2 })).toMatchObject({
    enabled: false,
    resolution: 2,
  })
})
