import { expect, test } from 'bun:test'
import { alpha, passthrough } from './basic'
import { filter } from './filter'

test("a filter is plain data: one pass, Pixi's defaults where they fit a scene in CSS pixels", () => {
  expect(filter({ fragment: 'F', uniforms: { uTime: 0 } })).toEqual({
    passes: [{ fragment: 'F' }],
    uniforms: { uTime: 0 },
    padding: 0,
    resolution: 'inherit',
    enabled: true,
    blendMode: 'inherit',
    antialias: false,
    clipToViewport: true,
    backdrop: false,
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
