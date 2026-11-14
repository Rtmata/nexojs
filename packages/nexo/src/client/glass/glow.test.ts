import { expect, test } from 'bun:test'
import { glow } from './glow'

test("pixi-filters' defaults (GlowFilter.DEFAULT_OPTIONS)", () => {
  expect(glow()).toMatchObject({
    distance: 10,
    outerStrength: 4,
    innerStrength: 0,
    color: 0xffffff,
    alpha: 1,
    quality: 0.1,
    knockout: false,
  })
})

test('the loop bounds are written into the shader as pixi-filters writes them; padding is the distance', () => {
  const halo = glow()
  const plan = halo.make(halo)
  expect(plan.padding).toBe(10)
  expect(plan.passes[0]!.fragment).toContain('const float DIST = 10.0;')
  expect(plan.passes[0]!.fragment).toContain('min(1.0000000, PI * 2.)')
  expect(plan.passes[0]!.uniforms).toEqual({
    uStrength: [0, 4],
    uColor: [1, 1, 1],
    uAlpha: 1,
    uKnockout: 0,
  })
})

test('changing a field changes the next make', () => {
  const halo = glow({ color: 0x00ff00 })
  Object.assign(halo, { distance: 4, quality: 0.5, innerStrength: 2 })
  Object.assign(halo, { knockout: true, alpha: 0.5 })
  const plan = halo.make(halo)
  expect(plan.padding).toBe(4)
  expect(plan.passes[0]!.fragment).toContain('const float DIST = 4.0;')
  expect(plan.passes[0]!.fragment).toContain('min(0.5000000, PI * 2.)')
  expect(plan.passes[0]!.uniforms).toMatchObject({
    uStrength: [2, 4],
    uColor: [0, 1, 0],
    uAlpha: 0.5,
    uKnockout: 1,
  })
})
