import { expect, test } from 'bun:test'
import { godray } from './godray'

test("pixi-filters' defaults (GodrayFilter.DEFAULT_OPTIONS)", () => {
  expect(godray()).toMatchObject({
    angle: Math.PI / 6,
    gain: 0.5,
    lacunarity: 2.5,
    parallel: true,
    time: 0,
    center: [0, 0],
    alpha: 1,
  })
})

test('parallel rays take the angle as their light; no padding', () => {
  const light = godray({ angle: Math.PI / 2 })
  const plan = light.make(light)
  const uniforms = plan.passes[0]!.uniforms!
  const toward = uniforms.uLight as number[]
  expect(toward.map((v) => Math.round(v * 1e9) / 1e9)).toEqual([0, 1])
  expect(uniforms).toMatchObject({
    uParallel: 1,
    uTime: 0,
    uRay: [0.5, 2.5, 1],
  })
  expect(plan.padding).toBe(0)
})

test('changing a field changes the next make: rays from the centre', () => {
  const light = godray()
  Object.assign(light, { parallel: false, center: [40, 10], time: 2 })
  Object.assign(light, { gain: 0.7, lacunarity: 3, alpha: 0.5 })
  expect(light.make(light).passes[0]!.uniforms).toEqual({
    uLight: [40, 10],
    uParallel: 0,
    uTime: 2,
    uRay: [0.7, 3, 0.5],
  })
})
