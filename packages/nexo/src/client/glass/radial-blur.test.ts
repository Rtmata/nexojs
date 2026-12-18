import { expect, test } from 'bun:test'
import { radialBlur } from './radial-blur'

test("pixi-filters' defaults (RadialBlurFilter.DEFAULT_OPTIONS)", () => {
  expect(radialBlur()).toMatchObject({
    angle: 0,
    center: [0, 0],
    kernelSize: 5,
    radius: -1,
  })
})

test('angle 0 reads nothing, as Pixi zeroes the kernel', () => {
  const spin = radialBlur()
  expect(spin.make(spin).passes[0]!.uniforms!.uKernelSize).toBe(0)
})

test('the next make: the angle, the kernel, a radius below 0 as -1; no padding', () => {
  const spin = radialBlur()
  Object.assign(spin, { angle: Math.PI / 2, center: [30, 40], kernelSize: 9 })
  spin.radius = -5
  expect(spin.make(spin)).toEqual({
    passes: [
      expect.objectContaining({
        uniforms: {
          uRadian: Math.PI / 2,
          uCenter: [30, 40],
          uKernelSize: 9,
          uRadius: -1,
        },
      }),
    ],
    padding: 0,
  })
  spin.radius = Infinity
  expect(spin.make(spin).passes[0]!.uniforms!.uRadius).toBe(-1)
  spin.radius = 50
  expect(spin.make(spin).passes[0]!.uniforms!.uRadius).toBe(50)
})

test('a kernel past the 2048 reads the shader makes is sent as 2048, so a flat colour stays as bright', () => {
  const spin = radialBlur({ angle: 1, kernelSize: 4096 })
  expect(spin.make(spin).passes[0]!.uniforms!.uKernelSize).toBe(2048)
})

test('a kernel below 1 or not a number throws while it turns, naming the filter: the shader would read 2048 samples and divide by it', () => {
  for (const kernelSize of [-3, 0, NaN]) {
    const spin = radialBlur({ angle: 1, kernelSize })
    expect(() => spin.make(spin)).toThrow(
      `glass: radialBlur's kernelSize is ${kernelSize}; write a number of samples, 1 or more`,
    )
  }
})
