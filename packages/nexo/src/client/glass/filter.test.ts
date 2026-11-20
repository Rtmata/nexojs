import { expect, test } from 'bun:test'
import { alpha, passthrough } from './basic'
import { filter, vec3Of, vec4Of } from './filter'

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

test("vec3Of and vec4Of give a colour as a shader's uniform: red, green and blue (and alpha) from 0 to 1, straight; vec3Of refuses a colour with an alpha of its own", () => {
  const [r, g, b] = vec3Of(0xed427c)
  expect([r, g, b].map((c) => Math.round(c * 255))).toEqual([0xed, 0x42, 0x7c])
  expect(vec4Of([1, 0.5, 0, 0.25])).toEqual([1, 0.5, 0, 0.25])
  expect(() => vec3Of([1, 0, 0, 0.5])).toThrow('alpha')
})
