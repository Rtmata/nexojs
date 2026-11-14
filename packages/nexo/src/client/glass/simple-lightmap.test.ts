import { expect, test } from 'bun:test'
import { simpleLightmap } from './simple-lightmap'

const lightMap = { width: 4, height: 4 }

test("pixi-filters' defaults (SimpleLightmapFilter.DEFAULT_OPTIONS), the map given", () => {
  expect(simpleLightmap({ lightMap })).toMatchObject({
    lightMap,
    color: 0,
    alpha: 1,
  })
})

test('the next make reads the map as a sampler and the colour as channels; no padding', () => {
  const night = simpleLightmap({ lightMap })
  const other = { width: 2, height: 2 }
  Object.assign(night, { lightMap: other, color: 'white', alpha: 0.25 })
  night.color = 0x0000ff
  const { passes, padding } = night.make(night)
  expect(padding).toBe(0)
  expect(passes[0]!.samplers).toEqual({ uMapTexture: other })
  expect(passes[0]!.uniforms).toEqual({ uColor: [0, 0, 1], uAlpha: 0.25 })
})
