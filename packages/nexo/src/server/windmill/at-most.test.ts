import { describe, expect, test } from 'bun:test'
import { mapAtMost } from './at-most'

describe('mapAtMost', () => {
  test('never runs more than the limit at once, and keeps the order of the answers', async () => {
    let running = 0
    let most = 0
    const answers = await mapAtMost([5, 1, 4, 2, 3, 1, 2], 3, async (n) => {
      running++
      most = Math.max(most, running)
      await Bun.sleep(n)
      running--
      return n * 10
    })
    expect(most).toBe(3)
    expect(answers).toEqual([50, 10, 40, 20, 30, 10, 20])
  })

  test('a limit below 1 throws instead of answering with holes', async () => {
    for (const limit of [0, -1, NaN])
      await expect(mapAtMost([1], limit, async (n) => n)).rejects.toThrow(
        `windmill: mapAtMost: the limit is ${limit}; give at least 1`,
      )
  })
})
