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
  expect(passes[0]!.uniforms).toEqual({
    uScale: [20, 20],
    uRotation: [1, 0, -0, 1],
  })
})

test("the map's turn, without its size, is uRotation", () => {
  const turned = { ...map, rotation: Math.PI / 2, scaleX: 3, scaleY: -2 }
  const ripple = displacement({ map: turned })
  const rotation = ripple.make(ripple).passes[0]!.uniforms!
    .uRotation as number[]
  ;[0, 1, 1, 0].forEach((v, i) =>
    expect(Math.abs(rotation[i]!)).toBeCloseTo(v, 12),
  )
  expect([rotation[1], rotation[2]]).toEqual([1, 1]) // sin·sign(3), -sin·sign(-2)
})
