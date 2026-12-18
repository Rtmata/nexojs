import { expect, test } from 'bun:test'
import { motionBlur } from './motion-blur'

test("pixi-filters' defaults (MotionBlurFilter.DEFAULT_OPTIONS)", () => {
  expect(motionBlur()).toMatchObject({
    velocity: [0, 0],
    kernelSize: 5,
    offset: 0,
  })
})

test('standing still takes no samples; padding is 1', () => {
  const speed = motionBlur()
  expect(speed.make(speed)).toMatchObject({
    passes: [{ uniforms: { uKernelSize: 0 } }],
    padding: 1,
  })
})

test('changing a field changes the next make; padding is the larger velocity, whole, plus 1', () => {
  const speed = motionBlur()
  Object.assign(speed, { velocity: [3, -7.5], kernelSize: 9.7, offset: 2 })
  expect(speed.make(speed)).toMatchObject({
    passes: [
      { uniforms: { uVelocity: [3, -7.5], uKernelSize: 9, uOffset: 2 } },
    ],
    padding: 8,
  })
})

test('a kernel past the 2048 reads the shader makes is sent as 2048, so a flat colour stays as bright', () => {
  const speed = motionBlur({ velocity: [1, 0], kernelSize: 4096 })
  expect(speed.make(speed).passes[0]!.uniforms!.uKernelSize).toBe(2048)
})

test('a kernel below 1 or not a number throws while it moves, naming the filter: the shader would read 2048 samples and divide by it', () => {
  for (const kernelSize of [-3, 0, NaN]) {
    const speed = motionBlur({ velocity: [10, 0], kernelSize })
    expect(() => speed.make(speed)).toThrow(
      `glass: motionBlur's kernelSize is ${kernelSize}; write a number of samples, 1 or more`,
    )
  }
})
