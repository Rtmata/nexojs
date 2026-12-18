import { describe, expect, test } from 'bun:test'
import { attributeOf, boolean, json, number, oneOf, string } from './params'

const isNumbers = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'number')

describe('param parsers', () => {
  test('missing → the fallback', () => {
    expect(number(3).parse(null, 'g.start')).toBe(3)
    expect(boolean().parse(null, 'g.loop')).toBe(false)
    expect(string('x').parse(null, 'g.s')).toBe('x')
    expect(json([], isNumbers).parse(null, 'g.shots')).toEqual([])
    expect(oneOf(['a', 'b'], 'a').parse(null, 'g.side')).toBe('a')
  })

  test('present → parsed; a boolean is its presence', () => {
    expect(number(0).parse('2.5', 'g.start')).toBe(2.5)
    expect(boolean().parse('', 'g.loop')).toBe(true)
    expect(json([], isNumbers).parse('[1,2]', 'g.shots')).toEqual([1, 2])
    expect(oneOf(['a', 'b'], 'a').parse('b', 'g.side')).toBe('b')
  })

  test("JSON's null is a value, not a failure", () => {
    const isNumbersOrNull = (value: unknown): value is number[] | null =>
      value === null || isNumbers(value)
    expect(json([1], isNumbersOrNull).parse('null', 'g.shots')).toBeNull()
  })

  test('invalid → an error naming the key', () => {
    expect(() => number(0).parse('two', 'gallery.start')).toThrow(
      'gallery.start: expected a number, got "two"',
    )
    expect(() => number(0).parse('', 'gallery.start')).toThrow(
      'expected a number',
    )
    expect(() => json([], isNumbers).parse('[1,', 'gallery.shots')).toThrow(
      'gallery.shots: expected JSON',
    )
    expect(() => oneOf(['a', 'b'], 'a').parse('c', 'gallery.side')).toThrow(
      'expected one of a, b',
    )
  })

  test('attribute names as dataset writes them', () => {
    expect(attributeOf('gallery', 'start')).toBe('data-gallery-start')
    expect(attributeOf('photo-strip', 'autoPlay')).toBe(
      'data-photo-strip-auto-play',
    )
  })
})

describe('json', () => {
  const isStrings = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === 'string')

  test('each missing attribute gets its own copy of the fallback', () => {
    const shots = json<string[]>([], isStrings)
    shots.parse(null, 'a.shots').push('x')
    expect(shots.parse(null, 'b.shots')).toEqual([])
  })

  test('a value its check refuses is an error naming the key and the check', () => {
    expect(() => json([], isStrings).parse('[1,null]', 'g.shots')).toThrow(
      'panel: g.shots: expected JSON that isStrings accepts, got "[1,null]"',
    )
  })
})

describe('boolean round trip (a fallback of true)', () => {
  test('"false" is the one text that turns it off; write() omits the fallback', () => {
    expect(boolean(true).parse(null, 'g.open')).toBe(true)
    expect(boolean(true).parse('false', 'g.open')).toBe(false)
    expect(boolean(true).parse('', 'g.open')).toBe(true)
    expect(boolean(true).write(false)).toBe('false')
    expect(boolean(true).write(true)).toBe(null)
    expect(boolean().write(true)).toBe(true)
    expect(boolean().write(false)).toBe(null)
  })
})

test("oneOf's fallback is one of its words", () => {
  const typed = () =>
    // @ts-expect-error 'c' is not in the list
    oneOf(['a', 'b'], 'c')
  void typed
})
