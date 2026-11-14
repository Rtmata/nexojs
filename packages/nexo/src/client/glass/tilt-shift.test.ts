import { expect, test } from 'bun:test'
import { tiltShift } from './tilt-shift'

test("pixi-filters' defaults: blur 100, gradientBlur 600, a line across Pixi's default 800 × 600", () => {
  expect(tiltShift()).toMatchObject({
    blur: 100,
    gradientBlur: 600,
    start: [0, 300],
    end: [800, 300],
  })
})

test("two passes, along the line and across it, as Pixi's updateDelta; no padding", () => {
  const model = tiltShift({ start: [0, 0], end: [3, 4] })
  model.blur = 20
  const { passes, padding } = model.make(model)
  expect(padding).toBe(0)
  expect(passes.map((p) => p.uniforms!.uDelta)).toEqual([
    [0.6, 0.8],
    [-0.8, 0.6],
  ])
  expect(passes[0]!.uniforms).toMatchObject({
    uBlur: [20, 600],
    uStart: [0, 0],
    uEnd: [3, 4],
  })
})
