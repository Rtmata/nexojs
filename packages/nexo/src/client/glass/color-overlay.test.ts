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

test("the colour is any opaque ColorSource; one with an alpha of its own throws, pointing at the filter's alpha", () => {
  const hit = colorOverlay({ color: 0x0000ff, alpha: 0.75 })
  expect(hit.make(hit)).toMatchObject({
    passes: [{ uniforms: { uColor: [0, 0, 1], uAlpha: 0.75 } }],
  })
  const half = colorOverlay({ color: [0, 0, 1, 0.5] })
  expect(() => half.make(half)).toThrow('its alpha in `alpha` (alpha: 0.5)')
})
