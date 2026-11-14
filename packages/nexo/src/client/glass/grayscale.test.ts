import { expect, test } from 'bun:test'
import { luma } from './grayscale'

test("one pass of Rec. 601 luma, no padding, as pixi-filters' GrayscaleFilter", () => {
  const grey = luma()
  const plan = grey.make(grey)
  expect(plan.padding).toBe(0)
  expect(plan.passes[0]!.fragment).toContain('vec3(0.299, 0.587, 0.114)')
})

test('settings any filter takes stay on the filter', () => {
  expect(luma({ resolution: 2 })).toMatchObject({ resolution: 2 })
})
