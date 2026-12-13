import { describe, expect, test } from 'bun:test'
import { samePage, segmentsOf, splitNames, withSegments } from './segment-url'

describe('segmentsOf', () => {
  test('reads the names a URL asks for', () => {
    expect(
      segmentsOf('http://m.test/es/arcade?_segment=shelf,counter'),
    ).toEqual(['shelf', 'counter'])
    expect(segmentsOf(new URL('http://m.test/es/arcade'))).toEqual([])
  })

  test('accepts a path alone', () => {
    expect(segmentsOf('/es/arcade?_segment=shelf')).toEqual(['shelf'])
  })
})

describe('withSegments', () => {
  test('adds the parameter without touching the rest', () => {
    const url = new URL('http://m.test/es/arcade?page=2#top')
    expect(withSegments(url, ['shelf']).href).toBe(
      'http://m.test/es/arcade?page=2&_segment=shelf#top',
    )
    expect(url.href).toBe('http://m.test/es/arcade?page=2#top')
  })

  test('several names keep their commas readable', () => {
    const url = new URL('http://m.test/es/arcade')
    expect(withSegments(url, ['shelf', 'counter']).href).toBe(
      'http://m.test/es/arcade?_segment=shelf,counter',
    )
    expect(segmentsOf(withSegments(url, ['shelf', 'counter']))).toEqual([
      'shelf',
      'counter',
    ])
  })

  test('a name with query characters arrives as it was named', () => {
    const url = new URL('http://m.test/es/arcade')
    const asked = withSegments(url, ['a+b', 'c&d'])
    expect(asked.search).toBe('?_segment=a%2Bb,c%26d')
    expect(segmentsOf(asked)).toEqual(['a+b', 'c&d'])
  })

  test('the rest of the query stays as written', () => {
    const raw = new URL(
      'http://m.test/a?from=/lobby&q=a%20b&_segment=x&tag=c:d',
    )
    expect(withSegments(raw, []).href).toBe(
      'http://m.test/a?from=/lobby&q=a%20b&tag=c:d',
    )
    expect(withSegments(new URL('http://m.test/a?etag'), ['s']).href).toBe(
      'http://m.test/a?etag&_segment=s',
    )
    expect(withSegments(new URL('http://m.test/a?_segment=x'), []).href).toBe(
      'http://m.test/a',
    )
  })

  test('with no names, removes it', () => {
    const url = new URL('http://m.test/a?_segment=shelf&x=1')
    expect(withSegments(url, []).href).toBe('http://m.test/a?x=1')
  })
})

describe('splitNames', () => {
  test('splits on commas and ignores blanks', () => {
    expect(splitNames(' shelf , counter,,')).toEqual(['shelf', 'counter'])
    expect(splitNames(null)).toEqual([])
    expect(splitNames('')).toEqual([])
  })
})

describe('splitNames', () => {
  test('each name once, blanks dropped', () => {
    expect(splitNames('shelf, shelf, , counter')).toEqual(['shelf', 'counter'])
  })
})

describe('samePage', () => {
  const page = (href: string) => new URL(href, 'http://m.test')
  test('ignores segments, the hash and how the query is spelled', () => {
    expect(samePage(page('/a?etag'), page('/a?etag=&_segment=shelf#x'))).toBe(
      true,
    )
    expect(samePage(page('/a?p=1'), page('/a?p=2'))).toBe(false)
    expect(samePage(page('/a'), page('/b'))).toBe(false)
  })
})

describe('an encoded parameter name', () => {
  test('?%5Fsegment is the segment parameter: removed and replaced', () => {
    const url = new URL('http://m.test/a?%5Fsegment=shelf&x=1')
    expect(withSegments(url, []).href).toBe('http://m.test/a?x=1')
    expect(segmentsOf(withSegments(url, ['counter']))).toEqual(['counter'])
  })
})
