import { expect, test } from 'bun:test'
import { colorReplace } from './color-replace'

test("pixi-filters' defaults (ColorReplaceFilter.DEFAULT_OPTIONS): red to black, tolerance 0.4", () => {
  expect(colorReplace()).toMatchObject({
    originalColor: 0xff0000,
    targetColor: 0x000000,
    tolerance: 0.4,
  })
})

test('the fields are the uniforms of the next make; no padding', () => {
  const team = colorReplace()
  Object.assign(team, { originalColor: 0x00ff00, targetColor: 0x0000ff })
  team.tolerance = 0.1
  expect(team.make(team)).toMatchObject({
    passes: [
      {
        uniforms: {
          uOriginalColor: [0, 1, 0],
          uTargetColor: [0, 0, 1],
          uTolerance: 0.1,
        },
      },
    ],
    padding: 0,
  })
})
