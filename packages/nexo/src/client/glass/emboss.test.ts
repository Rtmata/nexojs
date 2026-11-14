import { expect, test } from 'bun:test'
import { emboss } from './emboss'

test("pixi-filters' default: strength 5", () => {
  expect(emboss().strength).toBe(5)
})

test('strength is the uniform of the next make; no padding', () => {
  const relief = emboss({ blendMode: 'add' })
  relief.strength = 2
  expect(relief.make(relief)).toMatchObject({
    passes: [{ uniforms: { uStrength: 2 } }],
    padding: 0,
  })
  expect(relief.blendMode).toBe('add')
})
