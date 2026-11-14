import { expect, test } from 'bun:test'
import { crossHatch } from './cross-hatch'

test('one pass, no uniforms of its own, no padding, as pixi-filters', () => {
  const sketch = crossHatch()
  const plan = sketch.make(sketch)
  expect(plan.padding).toBe(0)
  expect(plan.passes).toHaveLength(1)
  expect(plan.passes[0]!.uniforms).toBeUndefined()
})

test('settings any filter takes stay on the filter', () => {
  expect(crossHatch({ enabled: false })).toMatchObject({ enabled: false })
})
