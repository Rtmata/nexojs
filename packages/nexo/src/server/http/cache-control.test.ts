import { describe, expect, test } from 'bun:test'
import { cacheControlOf } from './cache-control'

describe('cacheControlOf', () => {
  test('ask every time unless told how long to keep', () => {
    expect(cacheControlOf(undefined)).toBe('no-cache')
    expect(cacheControlOf('immutable')).toBe(
      'public, max-age=31536000, immutable',
    )
    expect(cacheControlOf(60 * 60 * 1000)).toBe('public, max-age=3600') // ms in, seconds out
    expect(cacheControlOf(false)).toBeNull()
  })

  test('part of a second rounds up: it never becomes max-age=0', () => {
    expect(cacheControlOf(1)).toBe('public, max-age=1')
    expect(cacheControlOf(1500)).toBe('public, max-age=2')
    expect(cacheControlOf(0)).toBe('public, max-age=0')
  })
})
