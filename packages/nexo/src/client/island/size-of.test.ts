import { describe, expect, test } from 'bun:test'
import { sizeOf } from './pieces/bounds'
import { sprite } from './nodes'

const texture = { handle: null, width: 40, height: 20 } as never

describe('sizeOf', () => {
  test('a null size reads the texture; a number keeps its own', () => {
    expect(sizeOf(sprite(texture))).toStrictEqual({ width: 40, height: 20 })
    expect(sizeOf(sprite(texture, { width: 64 }))).toStrictEqual({
      width: 64,
      height: 20,
    })
  })
})
