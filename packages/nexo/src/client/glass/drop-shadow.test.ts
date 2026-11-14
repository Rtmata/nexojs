import { expect, test } from 'bun:test'
import { dropShadow } from './drop-shadow'

test("pixi-filters' defaults (DropShadowFilter.DEFAULT_OPTIONS)", () => {
  expect(dropShadow()).toMatchObject({
    offset: [4, 4],
    color: 0,
    alpha: 0.5,
    shadowOnly: false,
    blur: 2,
    quality: 3,
    kernels: null,
    pixelSize: [1, 1],
  })
})

test('the shadow pass, then one Kawase pass per kernel; padding as pixi-filters works it out', () => {
  const shadow = dropShadow({ shadowOnly: true, color: 0xff8000, alpha: 0.25 })
  const plan = shadow.make(shadow)
  expect(plan.passes).toHaveLength(4)
  expect(plan.passes[0]!.uniforms).toEqual({
    uOffset: [4, 4],
    uColor: [1, 128 / 255, 0],
    uAlpha: 0.25,
  })
  expect(plan.passes[1]!.uniforms).toEqual({ uOffset: [2.5, 2.5] })
  expect(plan.padding).toBe(4 + 2 * 2 + 3 * 4)
})

test('changing a field changes the next make', () => {
  const shadow = dropShadow({ shadowOnly: true })
  shadow.offset = [-10, 3]
  shadow.kernels = [6, 2]
  shadow.pixelSize = [2, 2]
  const plan = shadow.make(shadow)
  expect(plan.passes[0]!.uniforms!.uOffset).toEqual([-10, 3])
  expect(plan.passes.slice(1).map((p) => p.uniforms!.uOffset)).toEqual([
    [13, 13],
    [5, 5],
  ])
  expect(plan.padding).toBe(10 + 6 * 2 + 2 * 4)
})

test('with the node drawn over its shadow it throws, saying what to do', () => {
  const shadow = dropShadow()
  expect(() => shadow.make(shadow)).toThrow(
    "glass: dropShadow can't draw the node over its shadow yet",
  )
})
