import { expect, test } from 'bun:test'
import { colorMap } from './color-map'

const table = { width: 256, height: 16 }

test("pixi-filters' mix 1 by default; the table is the one given", () => {
  const grade = colorMap({ colorMap: table })
  expect(grade).toMatchObject({ mix: 1, colorMap: table })
})

test("the slices are worked out from the table's height, as Pixi's setter does; no padding", () => {
  const grade = colorMap({ colorMap: table, mix: 0.5 })
  const { passes, padding } = grade.make(grade)
  expect(padding).toBe(0)
  expect(passes[0]!.samplers).toEqual({ uMapTexture: table })
  expect(passes[0]!.uniforms).toEqual({
    uMix: 0.5,
    uSize: 16,
    uSliceSize: 1 / 16,
    uSlicePixelSize: 1 / 256,
    uSliceInnerSize: 15 / 256,
  })
})

test('a new table or mix changes the next make', () => {
  const grade = colorMap({ colorMap: table })
  const small = { width: 4, height: 2 }
  Object.assign(grade, { colorMap: small, mix: 0 })
  const { passes } = grade.make(grade)
  expect(passes[0]!.samplers).toEqual({ uMapTexture: small })
  expect(passes[0]!.uniforms).toMatchObject({ uMix: 0, uSize: 2 })
})
