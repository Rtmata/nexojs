import { describe, expect, test } from 'bun:test'
import { schedule } from './schedule'
import { stagger } from './stagger'

describe('schedule', () => {
  test('with no position, each segment goes after the previous one', () => {
    const table = schedule([
      { length: 300, position: {} },
      { length: 400, position: {} },
    ])
    expect(table).toEqual({ starts: [0, 300], end: 700 })
  })

  test('the room: shelves 200 ms after the title starts, the counter 100 ms before they end', () => {
    const table = schedule([
      { length: 300, position: {} },
      { length: 400, position: { with: 'previous', delay: 200 } },
      { length: 800, position: { delay: -100 } },
    ])
    expect(table).toEqual({ starts: [0, 200, 500], end: 1300 })
  })

  test('a label marks where the previous segment ended', () => {
    const table = schedule([
      { length: 300, position: {} },
      { label: 'lights' },
      { length: 100, position: { at: 1000 } },
      { length: 200, position: { with: 'lights' } },
    ])
    expect(table.starts).toEqual([0, 1000, 300])
    expect(table.end).toBe(1100)
  })

  test('nothing starts before 0', () => {
    expect(
      schedule([{ length: 100, position: { delay: -50 } }]).starts,
    ).toEqual([0])
  })

  test('an unknown label names the ones there are', () => {
    expect(() =>
      schedule([{ label: 'a' }, { length: 1, position: { with: 'b' } }]),
    ).toThrow('no label "b" before this segment (labels: a)')
  })
})

describe('stagger', () => {
  test('from the first, the last, the center and the edges', () => {
    const of = (s: ReturnType<typeof stagger>) =>
      [0, 1, 2, 3, 4].map((i) => s(i, 5))
    expect(of(stagger(50))).toEqual([0, 50, 100, 150, 200])
    expect(of(stagger(50, { from: 'last' }))).toEqual([200, 150, 100, 50, 0])
    expect(of(stagger(50, { from: 'center' }))).toEqual([100, 50, 0, 50, 100])
    expect(of(stagger(50, { from: 'edges', start: 10 }))).toEqual([
      10, 60, 110, 60, 10,
    ])
  })

  test('grid: the distance from `from` across rows and columns, in reading order', () => {
    // 3 columns, 2 rows: 0 1 2 / 3 4 5
    const of = (s: ReturnType<typeof stagger>) =>
      [0, 1, 2, 3, 4, 5].map((i) => Math.round(s(i, 6)))
    expect(of(stagger(100, { grid: [3, 2] }))).toEqual([
      0, 100, 200, 100, 141, 224,
    ])
    expect(of(stagger(100, { grid: [3, 2], from: 'last' }))).toEqual([
      224, 141, 100, 200, 100, 0,
    ])
    expect(of(stagger(100, { grid: [3, 2], from: 'center' }))).toEqual([
      112, 50, 112, 112, 50, 112,
    ])
    expect(of(stagger(100, { grid: [3, 2], from: 4 }))).toEqual([
      141, 100, 141, 100, 0, 100,
    ])
  })

  test("grid: 'last' is the list's last element, in a grid it doesn't fill", () => {
    // 3 columns, 2 rows, 5 elements: 0 1 2 / 3 4; the last is 4
    const delays = [0, 1, 2, 3, 4].map((i) =>
      Math.round(stagger(100, { grid: [3, 2], from: 'last' })(i, 5)),
    )
    expect(delays).toEqual([141, 100, 141, 100, 0])
  })

  test('grid: columns and rows are whole numbers from 1, an index is a cell of it', () => {
    for (const grid of [
      [0, 2],
      [3, 1.5],
    ] as const)
      expect(() => stagger(100, { grid })).toThrow(
        `theater: stagger: grid is [${grid.join(', ')}]; write [columns, rows], each a whole number from 1`,
      )
    for (const from of [-1, 6, 1.5])
      expect(() => stagger(100, { grid: [3, 2], from })).toThrow(
        `theater: stagger: from ${from} is not a cell of a 3 × 2 grid; write an index from 0 to 5`,
      )
  })

  test('axis: only the distance across columns, or across rows', () => {
    const of = (s: ReturnType<typeof stagger>) =>
      [0, 1, 2, 3, 4, 5].map((i) => s(i, 6))
    expect(of(stagger(100, { grid: [3, 2], axis: 'x' }))).toEqual([
      0, 100, 200, 0, 100, 200,
    ])
    expect(of(stagger(100, { grid: [3, 2], axis: 'y' }))).toEqual([
      0, 0, 0, 100, 100, 100,
    ])
  })

  test('a grid takes no edges, and an axis needs a grid', () => {
    // @ts-expect-error — no edges on a grid
    expect(() => stagger(100, { grid: [3, 2], from: 'edges' })).toThrow(
      "theater: stagger: from 'edges' has no place on a grid; write 'first', 'last', 'center' or an index",
    )
    // @ts-expect-error — axis without grid
    expect(() => stagger(100, { axis: 'x' })).toThrow(
      'theater: stagger: axis measures across a grid; give grid: [columns, rows]',
    )
  })
})
