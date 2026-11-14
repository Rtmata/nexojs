import { expect, test } from 'bun:test'
import { pixelate } from './pixelate'

test("Pixi's size 10 each way by default; a number is both", () => {
  expect(pixelate().size).toEqual([10, 10])
  expect(pixelate({ size: 4 }).size).toEqual([4, 4])
  expect(pixelate({ size: [3, 5] }).size).toEqual([3, 5])
})

test('the next make takes the size; no padding', () => {
  const blocky = pixelate()
  blocky.size = [8, 2]
  expect(blocky.make(blocky)).toMatchObject({
    passes: [{ uniforms: { uSize: [8, 2] } }],
    padding: 0,
  })
})
