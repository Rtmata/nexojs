import { expect, test } from 'bun:test'
import { displacement } from './displacement'

const placed = {
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  originX: 0,
  originY: 0,
  pivotX: 0,
  pivotY: 0,
}
const map = { ...placed, texture: { width: 4, height: 4 } }

test("Pixi's scale 20 each way by default; a number is both", () => {
  expect(displacement({ map }).scale).toEqual([20, 20])
  expect(displacement({ map, scale: 5 }).scale).toEqual([5, 5])
  expect(displacement({ map, scale: [3, 4] }).scale).toEqual([3, 4])
})

test('one pass: the map as a sampler and a sprite matrix, no padding', () => {
  const ripple = displacement({ map })
  const { passes, padding } = ripple.make(ripple)
  expect(padding).toBe(0)
  expect(passes[0]!.samplers).toEqual({ uMapTexture: map.texture })
  expect(passes[0]!.spriteMatrices).toEqual({ uFilterMatrix: map })
  expect(passes[0]!.spriteRotations).toEqual({ uRotation: map })
  expect(passes[0]!.uniforms).toEqual({ uScale: [20, 20] })
})
