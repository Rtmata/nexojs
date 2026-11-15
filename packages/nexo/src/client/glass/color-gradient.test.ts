import { expect, test } from 'bun:test'
import { colorGradient } from './color-gradient'

test("pixi-filters' defaults (ColorGradientFilter.defaults): linear, red to blue, π / 2 (90°)", () => {
  expect(colorGradient()).toMatchObject({
    type: 'linear',
    stops: [
      { offset: 0, color: 0xff0000, alpha: 1 },
      { offset: 1, color: 0x0000ff, alpha: 1 },
    ],
    angle: Math.PI / 2,
    alpha: 1,
    maxColors: 0,
    replace: false,
  })
})

test('the stops are packed by offset, the 32 slots filled with zeros; the angle π / 2 (90°) less, as Pixi stores it', () => {
  const sunset = colorGradient({
    type: 'conic',
    stops: [
      { offset: 1, color: 0x0000ff, alpha: 0.5 },
      { offset: 0, color: 0xff0000, alpha: 1 },
      { offset: 0.5, color: 0x00ff00, alpha: 1 },
    ],
    angle: Math.PI / 6,
  })
  const { passes, padding } = sunset.make(sunset)
  const uniforms = passes[0]!.uniforms!
  expect(padding).toBe(0)
  const [type, angle, ...rest] = uniforms.uOptions as number[]
  expect([type, ...rest]).toEqual([2, 1, 0])
  expect(angle).toBeCloseTo(-Math.PI / 3, 12)
  expect(uniforms.uCounts).toEqual([3, 0])
  expect((uniforms.uColors as number[]).slice(0, 10)).toEqual([
    1, 0, 0, 0, 1, 0, 0, 0, 1, 0,
  ])
  expect((uniforms.uStops as number[]).slice(0, 13)).toEqual([
    0, 1, 0, 0, 0.5, 1, 0, 0, 1, 0.5, 0, 0, 0,
  ])
  expect(uniforms.uColors).toHaveLength(96)
  expect(uniforms.uStops).toHaveLength(128)
})

test('changing a field changes the next make', () => {
  const sunset = colorGradient()
  Object.assign(sunset, { type: 'radial', alpha: 0.5, maxColors: 4 })
  sunset.replace = true
  const uniforms = sunset.make(sunset).passes[0]!.uniforms!
  expect(uniforms.uOptions).toEqual([1, 0, 0.5, 1])
  expect(uniforms.uCounts).toEqual([2, 4])
})

test('fewer than 2 stops or more than 32 throw, when made and when drawn', () => {
  const one = [{ offset: 0, color: 0, alpha: 1 }]
  expect(() => colorGradient({ stops: one })).toThrow(
    'glass: colorGradient takes 2 to 32 stops, not 1',
  )
  const sunset = colorGradient()
  sunset.stops = Array(33).fill(one[0])
  expect(() => sunset.make(sunset)).toThrow('not 33')
})

test('a type it does not know throws, made or changed, naming the three it knows', () => {
  const message =
    "glass: colorGradient's type is 'diagonal'; write 'linear', 'radial' or 'conic'"
  expect(() =>
    colorGradient({ type: 'diagonal' as unknown as 'linear' }),
  ).toThrow(message)
  const sunset = colorGradient()
  Object.assign(sunset, { type: 'diagonal' })
  expect(() => sunset.make(sunset)).toThrow(message)
})
