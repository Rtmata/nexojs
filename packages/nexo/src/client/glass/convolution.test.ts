import { expect, test } from 'bun:test'
import { convolution } from './convolution'

test("pixi-filters' defaults (ConvolutionFilter.DEFAULT_OPTIONS): nine zeros, 200 × 200", () => {
  expect(convolution()).toMatchObject({
    matrix: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    width: 200,
    height: 200,
  })
})

test('the matrix given is copied: changing the one passed in changes nothing', () => {
  const given = [0, 0, 0, 0, 1, 0, 0, 0, 0]
  const edges = convolution({ matrix: given })
  given[4] = 7
  expect(edges.matrix[4]).toBe(1)
})

test('the fields are the uniforms of the next make, the step 1 / size; no padding', () => {
  const edges = convolution()
  Object.assign(edges, { matrix: [1, 2, 3, 4, 5, 6, 7, 8, 9], width: 100 })
  edges.height = 50
  expect(edges.make(edges)).toMatchObject({
    passes: [
      {
        uniforms: {
          uMatrix: [1, 2, 3, 4, 5, 6, 7, 8, 9],
          uTexelSize: [0.01, 0.02],
        },
      },
    ],
    padding: 0,
  })
})

test('a matrix of other than 9 finite numbers throws, when made and on the next make', () => {
  expect(() => convolution({ matrix: [0, 1, 0, 1, -4, 1, 0, 1] })).toThrow(
    "glass: convolution's matrix has 8 numbers; write 9 finite numbers",
  )
  const edges = convolution()
  edges.matrix = [0, 0, 0, 0, NaN, 0, 0, 0, 0]
  expect(() => edges.make(edges)).toThrow(
    "glass: convolution's matrix is [0, 0, 0, 0, NaN, 0, 0, 0, 0]; write 9 finite numbers",
  )
})

test('a matrix with holes (new Array(9)) throws: a hole is no number', () => {
  expect(() => convolution({ matrix: new Array(9) })).toThrow(
    `glass: convolution's matrix is [${Array(9).fill('undefined').join(', ')}]; write 9 finite numbers`,
  )
})
