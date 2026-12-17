import { expect, test } from 'bun:test'
import { alpha, passthrough } from './basic'
import { filter, rgbOf, rgbaOf } from './filter'

test("a filter is plain data: one pass, Pixi's defaults where they fit a scene in CSS pixels", () => {
  const { make, ...fields } = filter({ fragment: 'F', uniforms: { uTime: 0 } })
  expect(fields).toEqual({
    passes: [{ fragment: 'F' }],
    uniforms: { uTime: 0 },
    padding: 0,
    resolution: 'inherit',
    enabled: true,
    blendMode: 'inherit',
    antialias: 'inherit',
    clipToViewport: true,
    backdrop: false,
  })
  expect(make(filter({ fragment: 'F', padding: 3 }))).toEqual({
    passes: [{ fragment: 'F' }],
    padding: 3,
  })
})

test('passes are kept in order, each with its own samplers; settings stay on the filter', () => {
  const map = { width: 1, height: 1 }
  const made = filter({
    passes: [{ fragment: 'A' }, { fragment: 'B', samplers: { uMap: map } }],
    padding: 6,
  })
  expect(made.passes).toEqual([
    { fragment: 'A' },
    { fragment: 'B', samplers: { uMap: map } },
  ])
  expect(made.padding).toBe(6)
})

test('each filter has its own uniforms and passes: changing one changes no other', () => {
  const [a, b] = [alpha({ alpha: 0.5 }), alpha()]
  a.uniforms.uAlpha = 0.25
  expect([a.uniforms.uAlpha, b.uniforms.uAlpha]).toEqual([0.25, 1])
})

test('passthrough takes the settings any filter does', () => {
  expect(passthrough({ blendMode: 'add' }).blendMode).toBe('add')
})

test("rgbOf and rgbaOf give a colour as a shader's uniform: red, green and blue (and alpha) from 0 to 1, straight; rgbOf refuses a colour with an alpha of its own", () => {
  const [r, g, b] = rgbOf(0xed427c)
  expect([r, g, b].map((c) => Math.round(c * 255))).toEqual([0xed, 0x42, 0x7c])
  expect(rgbaOf([1, 0.5, 0, 0.25])).toEqual([1, 0.5, 0, 0.25])
  expect(() => rgbOf([1, 0, 0, 0.5])).toThrow('alpha')
})

test("the one-pass form keeps the pass's sprite matrices and turns, as passes: [pass] does", () => {
  const mapSprite = {}
  const shader = {
    fragment: 'F',
    spriteMatrices: { uMapMatrix: mapSprite },
    spriteRotations: { uRotation: mapSprite },
  }
  const one = filter(shader)
  expect(one.passes).toEqual(filter({ passes: [shader] }).passes)
  expect(one).not.toHaveProperty('spriteMatrices')
  expect(one).not.toHaveProperty('spriteRotations')
})

test('an option given as undefined takes its default, as one left out does', () => {
  const made = filter({
    fragment: 'F',
    uniforms: undefined,
    resolution: undefined,
    enabled: undefined,
    padding: undefined,
  })
  expect(made).toMatchObject({
    uniforms: {},
    resolution: 'inherit',
    enabled: true,
    padding: 0,
  })
})
