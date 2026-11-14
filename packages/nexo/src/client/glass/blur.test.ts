import { expect, test } from 'bun:test'
import { blur } from './blur'

const strengths = (soft: ReturnType<typeof blur>) =>
  soft.make(soft).passes.map((pass) => pass.uniforms!.uStrength as number)

test("Pixi's defaults: strength 8, quality 4, kernel 5, edges spread", () => {
  const { make: _make, uniforms: _u, ...fields } = blur()
  expect(fields).toMatchObject({
    strength: 8,
    strengthX: null,
    strengthY: null,
    quality: 4,
    kernelSize: 5,
    repeatEdgePixels: false,
  })
})

test('quality passes across then down, the first at strength / √(1 + ¼ + …), each next half', () => {
  const four = strengths(blur())
  expect(four).toHaveLength(8)
  expect(four[0]).toBeCloseTo(6.941774650196997, 10)
  expect(four.slice(0, 4).map((s) => s / four[0]!)).toEqual([
    1, 0.5, 0.25, 0.125,
  ])
  expect(four.slice(4)).toEqual(four.slice(0, 4))
  expect(strengths(blur({ quality: 2 }))[0]).toBeCloseTo(7.155417527999327, 10)
  expect(strengths(blur({ quality: 1 }))).toEqual([8, 8])
})

test('horizontal passes read along x, vertical ones along y', () => {
  const { passes } = blur({ quality: 1 }).make(blur({ quality: 1 }))
  expect(passes[0]!.vertex).toContain('uInputSize.z * uStrength')
  expect(passes[0]!.vertex).toContain('vec2(-2.0 * pixelStrength, 0.0)')
  expect(passes[1]!.vertex).toContain('uInputSize.w * uStrength')
  expect(passes[1]!.fragment).toContain('* 0.250301')
})

test('padding is twice the larger strength, none when the edge pixels repeat', () => {
  const soft = blur({ strengthX: 3, strengthY: -5 })
  expect(soft.make(soft).padding).toBe(10)
  soft.repeatEdgePixels = true
  expect(soft.make(soft).padding).toBe(0)
})

test('a direction with strength 0 has no passes', () => {
  const across = blur({ strengthY: 0, quality: 3 })
  expect(across.make(across).passes.map((p) => p.vertex)).toEqual(
    Array(3).fill(expect.stringContaining('uInputSize.z')),
  )
  const none = blur({ strength: 0 })
  expect(none.make(none)).toEqual({ passes: [], padding: 0 })
})

test('changing a field changes the next make', () => {
  const soft = blur({ quality: 1 })
  soft.strength = 12
  expect([strengths(soft), soft.make(soft).padding]).toEqual([[12, 12], 24])
  soft.kernelSize = 9
  expect(soft.make(soft).passes[0]!.vertex).toContain('vBlurTexCoords[9]')
})

test('a kernel size Pixi has no weights for throws', () => {
  const soft = blur({ kernelSize: 6 })
  expect(() => soft.make(soft)).toThrow(
    "glass: blur's kernelSize is 5, 7, 9, 11, 13 or 15, not 6",
  )
})

test('settings any filter takes stay on the filter', () => {
  expect(blur({ blendMode: 'add', resolution: 0.5 })).toMatchObject({
    blendMode: 'add',
    resolution: 0.5,
  })
})
