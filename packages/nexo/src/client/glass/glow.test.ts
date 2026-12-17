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
  expect(plan.passes[0]!.fragment).toContain('ANGLE_STEP_SIZE = 1.0000000;')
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
  expect(plan.passes[0]!.fragment).toContain('ANGLE_STEP_SIZE = 0.5000000;')
  expect(plan.passes[0]!.uniforms).toMatchObject({
    uStrength: [2, 4],
    uColor: [0, 1, 0],
    uAlpha: 0.5,
    uKnockout: 1,
  })
})

test('a distance below 0 or not finite, or a quality not above 0, throws, naming the field (the shader would not compile)', () => {
  const halo = glow()
  for (const distance of [-1, NaN]) {
    halo.distance = distance
    expect(() => halo.make(halo)).toThrow(
      `glass: glow's distance is ${distance}; write whole scene pixels, 0 or more`,
    )
  }
  Object.assign(halo, { distance: 10, quality: 0 })
  expect(() => halo.make(halo)).toThrow(
    "glass: glow's quality is 0; write a number above 0",
  )
})

test('a distance between whole pixels is rounded once: the shader and the padding read the same', () => {
  const halo = glow({ distance: 10.4 })
  const plan = halo.make(halo)
  expect(plan.passes[0]!.fragment).toContain('const float DIST = 10.0;')
  expect(plan.padding).toBe(10)
})

test('distance 0 draws no glow: no passes, the picture as it is', () => {
  const halo = glow({ distance: 0 })
  expect(halo.make(halo)).toEqual({ passes: [], padding: 0 })
})

test('distance 0 with knockout shows nothing: no glow, and knockout hides the picture', () => {
  const halo = glow({ distance: 0, knockout: true })
  const plan = halo.make(halo)
  expect(plan.passes).toHaveLength(1)
  expect(plan.passes[0]!.fragment).toContain('finalColor = vec4(0.0);')
  expect(plan.padding).toBe(0)
})
