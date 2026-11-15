import { expect, test } from 'bun:test'
import { colorOverlay } from './color-overlay'

test("pixi-filters' defaults (ColorOverlayFilter.DEFAULT_OPTIONS): black, alpha 1", () => {
  expect(colorOverlay()).toMatchObject({ color: 0x000000, alpha: 1 })
})

test('the fields are the uniforms of the next make; no padding', () => {
  const hit = colorOverlay()
  Object.assign(hit, { color: 0x00ff00, alpha: 0.25 })
  expect(hit.make(hit)).toMatchObject({
    passes: [{ uniforms: { uColor: [0, 1, 0], uAlpha: 0.25 } }],
    padding: 0,
  })
})

test("the colour is any ColorSource; its own alpha is left out, the alpha is the filter's", () => {
  const hit = colorOverlay({ color: [0, 0, 1, 0.5], alpha: 0.75 })
  expect(hit.make(hit)).toMatchObject({
    passes: [{ uniforms: { uColor: [0, 0, 1], uAlpha: 0.75 } }],
  })
})
