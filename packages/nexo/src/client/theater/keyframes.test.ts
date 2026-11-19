import { describe, expect, test } from 'bun:test'
import { framesOf, inTurn } from './keyframes'

describe('framesOf: one property, placed as WAAPI places frames', () => {
  test('by property: spread evenly; a lone value is where to go, at 1', () => {
    expect(framesOf({ opacity: [0, 0.5, 1] }, 'opacity')).toEqual([
      { value: 0, offset: 0 },
      { value: 0.5, offset: 0.5 },
      { value: 1, offset: 1 },
    ])
    expect(framesOf({ translate: '10px' }, 'translate')).toEqual([
      { value: '10px', offset: 1 },
    ])
    expect(framesOf({ opacity: [0, 1] }, 'translate')).toEqual([])
  })

  test('a list of frames: missing offsets spread between given ones; frames without the property left out', () => {
    const frames = framesOf(
      [
        { opacity: 0, translate: '0px' },
        { translate: '5px', easing: 'ease-in' },
        { opacity: 0.2, offset: 0.8 },
        { opacity: 1, composite: 'add' },
      ],
      'opacity',
    )
    expect(frames).toEqual([
      { value: 0, offset: 0 },
      { value: 0.2, offset: 0.8 },
      { value: 1, offset: 1, composite: 'add' },
    ])
    expect(framesOf([{ opacity: 0 }, {}, { opacity: 1 }], 'opacity')).toEqual([
      { value: 0, offset: 0 },
      { value: 1, offset: 1 },
    ])
    expect(framesOf([{ opacity: 1 }], 'opacity')).toEqual([
      { value: 1, offset: 1 },
    ])
  })
})

describe('inTurn: parts playing one property one after another', () => {
  const turn = (values: number[]) => ({
    frames: framesOf({ x: values }, 'x'),
    composite: 'replace' as const,
  })

  test('each part in its own stretch, its end held until the next one starts', () => {
    expect(inTurn('x', [turn([0, 1]), turn([5, 6])], (p) => p / 3)).toEqual([
      { x: 0, offset: 0, easing: 'linear', composite: 'replace' },
      { x: 1, offset: 1 / 3, easing: 'linear', composite: 'replace' },
      { x: 1, offset: 2 / 3, composite: 'replace' }, // held, then a jump
      { x: 5, offset: 2 / 3, easing: 'linear', composite: 'replace' },
      { x: 6, offset: 1, easing: 'linear', composite: 'replace' },
    ])
  })

  test('a part with only where to go starts from the held value; the first from what is under it', () => {
    const frames = inTurn('x', [turn([1]), turn([2])], (p) => p / 3)
    expect(frames.map((f) => [f.x, f.offset])).toEqual([
      [1, 1 / 3],
      [1, 2 / 3],
      [2, 1],
    ])
  })
})
