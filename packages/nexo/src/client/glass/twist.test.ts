import { expect, test } from 'bun:test'
import { twist } from './twist'

test("pixi-filters' defaults (TwistFilter.DEFAULT_OPTIONS), padding 20 included", () => {
  expect(twist()).toMatchObject({
    radius: 200,
    angle: 4,
    offset: [0, 0],
    padding: 20,
  })
})

test('the fields are the uniforms and padding of the next make', () => {
  const swirl = twist()
  Object.assign(swirl, { radius: 30, angle: -1, offset: [5, 6], padding: 0 })
  expect(swirl.make(swirl)).toMatchObject({
    passes: [{ uniforms: { uTwist: [30, -1], uOffset: [5, 6] } }],
    padding: 0,
  })
})
