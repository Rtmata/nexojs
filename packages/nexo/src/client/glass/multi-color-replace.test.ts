import { expect, test } from 'bun:test'
import { multiColorReplace } from './multi-color-replace'

test("pixi-filters' defaults: red to blue, tolerance 0.05, room for the pairs given", () => {
  expect(multiColorReplace()).toMatchObject({
    replacements: [[0xff0000, 0x0000ff]],
    tolerance: 0.05,
    maxColors: 1,
  })
})

test('the pairs are packed into the next make, -1 after the last; no padding', () => {
  const team = multiColorReplace({ maxColors: 3, tolerance: 0.1 })
  team.replacements.push([0x00ff00, 0xffffff])
  const plan = team.make(team)
  expect(plan.passes[0]!.fragment).toContain('const int MAX_COLORS = 3;')
  expect(plan.passes[0]!.uniforms).toEqual({
    uOriginalColors: [1, 0, 0, 0, 1, 0, -1, 0, 0],
    uTargetColors: [0, 0, 1, 1, 1, 1, 0, 0, 0],
    uTolerance: 0.1,
  })
  expect(plan.padding).toBe(0)
})

test('more pairs than maxColors throws, as pixi-filters does', () => {
  const team = multiColorReplace()
  team.replacements.push([0x00ff00, 0xffffff])
  expect(() => team.make(team)).toThrow(
    'glass: multiColorReplace has 2 replacements but room for maxColors 1',
  )
})
