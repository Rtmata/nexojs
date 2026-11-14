import { expect, test } from 'bun:test'
import { rgbSplit } from './rgb-split'

test("pixi-filters' defaults (RGBSplitFilter.DEFAULT_OPTIONS)", () => {
  expect(rgbSplit()).toMatchObject({
    red: [-10, 0],
    green: [0, 10],
    blue: [0, 0],
  })
})

test('the offsets are the uniforms of the next make; no padding', () => {
  const glitch = rgbSplit()
  glitch.red = [3, 4]
  glitch.blue = [-1, 2]
  expect(glitch.make(glitch)).toMatchObject({
    passes: [{ uniforms: { uRed: [3, 4], uGreen: [0, 10], uBlue: [-1, 2] } }],
    padding: 0,
  })
})
