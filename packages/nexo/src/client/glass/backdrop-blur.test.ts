import { expect, test } from 'bun:test'
import { backdropBlur } from './backdrop-blur'

test("Pixi's BlurFilter defaults, reading what is behind; no padding, as pixi-filters'", () => {
  const frost = backdropBlur()
  expect(frost).toMatchObject({
    strength: 8,
    strengthX: null,
    strengthY: null,
    quality: 4,
    kernelSize: 5,
    backdrop: true,
  })
  expect(frost.make(frost).padding).toBe(0)
})

test('the backdrop copied in, blurred across and down, then the node over it', () => {
  const frost = backdropBlur({ backdrop: false })
  expect(frost.backdrop).toBe(true) // it can't work without what is behind
  const passes = frost.make(frost).passes
  expect(passes).toHaveLength(1 + 4 + 4 + 1)
  expect(passes[0]!.fragment).toContain('uniform sampler2D uBackTexture;')
  expect(passes.at(-1)!.fragment).toContain('uniform sampler2D uFilterInput;')
})

test('changing a field changes the next make', () => {
  const frost = backdropBlur()
  Object.assign(frost, { strengthY: 0, quality: 2, kernelSize: 9 })
  const passes = frost.make(frost).passes
  expect(passes).toHaveLength(1 + 2 + 1)
  expect(passes[1]!.vertex).toContain('vBlurTexCoords[8]')
  expect(frost.make(frost).padding).toBe(0)
})
