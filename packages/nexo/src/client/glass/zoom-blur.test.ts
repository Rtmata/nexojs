import { expect, test } from 'bun:test'
import { zoomBlur } from './zoom-blur'

test("pixi-filters' defaults (ZoomBlurFilter.DEFAULT_OPTIONS)", () => {
  expect(zoomBlur()).toMatchObject({
    strength: 0.1,
    center: [0, 0],
    innerRadius: 0,
    radius: -1,
    maxKernelSize: 32,
  })
})

test('the next make: the radii, a radius below 0 as -1, the kernel in the shader; no padding', () => {
  const rush = zoomBlur()
  Object.assign(rush, { strength: 0.3, center: [7, 8], innerRadius: 10 })
  rush.radius = -3
  const { passes, padding } = rush.make(rush)
  expect(padding).toBe(0)
  expect(passes[0]!.uniforms).toEqual({
    uStrength: 0.3,
    uCenter: [7, 8],
    uRadii: [10, -1],
  })
  expect(passes[0]!.fragment).toContain('MAX_KERNEL_SIZE = 32.0;')
  Object.assign(rush, { radius: 40, maxKernelSize: 8 })
  const next = rush.make(rush).passes[0]!
  expect(next.uniforms!.uRadii).toEqual([10, 40])
  expect(next.fragment).toContain('MAX_KERNEL_SIZE = 8.0;')
})

test('a maxKernelSize that is not a number from 1 throws (no reads gives 0 / 0, NaN breaks the shader)', () => {
  const rush = zoomBlur()
  for (const maxKernelSize of [0, -4, NaN]) {
    rush.maxKernelSize = maxKernelSize
    expect(() => rush.make(rush)).toThrow(
      `glass: zoomBlur's maxKernelSize is ${maxKernelSize}; write a number of reads, 1 or more`,
    )
  }
})
