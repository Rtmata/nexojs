import { expect, test } from 'bun:test'
import { bevel } from './bevel'

test("pixi-filters' defaults (BevelFilter.DEFAULT_OPTIONS)", () => {
  expect(bevel()).toMatchObject({
    rotation: Math.PI / 4,
    thickness: 2,
    lightColor: 0xffffff,
    lightAlpha: 0.7,
    shadowColor: 0x000000,
    shadowAlpha: 0.7,
  })
})

test('the default offset is 2 at π / 4 (45°): √2 each way; padding 1, as Pixi', () => {
  const button = bevel()
  const { passes, padding } = button.make(button)
  const [x, y] = passes[0]!.uniforms!.uTransform as number[]
  expect(x).toBeCloseTo(Math.SQRT2, 10)
  expect(y).toBeCloseTo(Math.SQRT2, 10)
  expect(padding).toBe(1)
})

test('the fields are packed into the uniforms of the next make', () => {
  const button = bevel()
  Object.assign(button, {
    rotation: Math.PI / 2,
    thickness: 3,
    lightColor: 0xff0000,
  })
  Object.assign(button, { lightAlpha: 0.2, shadowColor: 0x0000ff })
  button.shadowAlpha = 0.9
  const uniforms = button.make(button).passes[0]!.uniforms!
  const [x, y] = uniforms.uTransform as number[]
  expect(x).toBeCloseTo(0, 10)
  expect(y).toBeCloseTo(3, 10)
  expect(uniforms).toMatchObject({
    uLightColor: [1, 0, 0],
    uLightAlpha: 0.2,
    uShadowColor: [0, 0, 1],
    uShadowAlpha: 0.9,
  })
})
