import { describe, expect, test } from 'bun:test'
import { ensureCacheOption } from './freshness'

describe('ensureCacheOption', () => {
  test('the forms it takes', () => {
    expect(ensureCacheOption(undefined)).toBeUndefined()
    expect(ensureCacheOption('immutable')).toBe('immutable')
    expect(ensureCacheOption(0)).toBe(0)
    expect(ensureCacheOption(false)).toBe(false)
  })

  test('anything else is a setup mistake', () => {
    for (const bad of ['forever', -1, 1.5, true, null])
      expect(() => ensureCacheOption(bad)).toThrow(
        `keep: cache takes 'immutable', a number of milliseconds or false, not ${JSON.stringify(bad)}`,
      )
  })
})
