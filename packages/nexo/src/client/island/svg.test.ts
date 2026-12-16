import { expect, test } from 'bun:test'
import { apply } from './matrix'
import { transformOf } from './svg'

/** Where the transform puts (x, y), rounded off float noise. */
const at = (text: string, x: number, y: number) =>
  apply(transformOf(text)!, x, y).map((n) => Math.round(n * 1e9) / 1e9)

test('transformOf reads each of SVG transform functions', () => {
  expect(transformOf('matrix(1 2 3 4 5 6)')).toEqual([1, 2, 3, 4, 5, 6])
  expect(at('translate(10)', 1, 1)).toEqual([11, 1])
  expect(at('translate(10, -5)', 1, 1)).toEqual([11, -4])
  expect(at('scale(2)', 3, 4)).toEqual([6, 8])
  expect(at('scale(2 3)', 3, 4)).toEqual([6, 12])
  expect(at('rotate(90)', 1, 0)).toEqual([0, 1])
  expect(at('rotate(90 10 10)', 20, 10)).toEqual([10, 20])
  expect(at('skewX(45)', 0, 2)).toEqual([2, 2])
  expect(at('skewY(45)', 2, 0)).toEqual([2, 2])
})

test('a list applies its last function first, separated by spaces or commas, numbers written any way SVG allows', () => {
  // scale, then move: the move isn't scaled
  expect(at('translate(10 0) scale(2)', 1, 0)).toEqual([12, 0])
  expect(at('scale(2),translate(10,0)', 1, 0)).toEqual([22, 0])
  expect(at('translate(1e1-5)', 0, 0)).toEqual([10, -5])
  expect(at('  rotate( 180 ) ', 1, 0)).toEqual([-1, 0])
  expect(transformOf('')).toEqual([1, 0, 0, 1, 0, 0])
})

test('transformOf gives null for text that is no transform list', () => {
  for (const text of [
    'rotate(45deg)',
    'translate(1 2 3)',
    'matrix(1 2 3)',
    'spin(4)',
    'scale(2) junk',
    'scale()',
  ])
    expect(transformOf(text)).toBeNull()
})

test('transformOf gives null for a name every object has (constructor, toString), as for any other it has no function for', () => {
  for (const text of [
    'constructor(1)',
    'toString(1)',
    'valueOf(1)',
    'hasOwnProperty(1)',
  ])
    expect(transformOf(text)).toBeNull()
})
