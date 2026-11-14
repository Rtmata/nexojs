import { expect, test } from 'bun:test'
import { dot } from './dot'

test("pixi-filters' defaults (DotFilter.DEFAULT_OPTIONS)", () => {
  expect(dot()).toMatchObject({ scale: 1, angle: 5, grayscale: true })
})

test('the fields are the uniforms of the next make, grayscale as 1 or 0; no padding', () => {
  const print = dot({ enabled: false })
  Object.assign(print, { scale: 0.5, angle: 1, grayscale: false })
  expect(print.make(print)).toMatchObject({
    passes: [{ uniforms: { uScale: 0.5, uAngle: 1, uGrayScale: 0 } }],
    padding: 0,
  })
  expect(print.enabled).toBe(false)
})
