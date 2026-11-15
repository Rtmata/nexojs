import { expect, test } from 'bun:test'
import { alpha, passthrough } from './basic'
import { filter } from './filter'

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
