/** domPlacementOf: the CSS that puts an element on a node, read from the nodes and the renderer alone. */
import { expect, test } from 'bun:test'
import { add } from '../line/tree'
import type { QuadBackend } from './backend'
import { domPlacementOf } from './dom-placement'
import { mapPosition } from './hit-test'
import { group, sprite } from './nodes'
import type { PixelPerfect } from './pixel-perfect'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }

/** A renderer on a surface of `size` real pixels. */
function viewOf(
  size: { width: number; height: number },
  options: { resolution?: number; pixelPerfect?: PixelPerfect } = {},
) {
  const backend = {
    ...WITHOUT_GPU_FILTERS,
    targetSize: () => size,
  } as unknown as QuadBackend<null>
  return renderer(null, { ...life, backend, ...options })
}

/** A sprite at (5, 0) in a group at (100, 50), turned a quarter and scaled 2. */
function scene(fields = {}) {
  const stage = group()
  const ship = group({
    x: 100,
    y: 50,
    rotation: Math.PI / 2,
    scaleX: 2,
    scaleY: 2,
    ...fields,
  })
  const sign = sprite(box, { x: 5 })
  add(ship, sign, life)
  add(stage, ship, life)
  return { stage, ship, sign }
}

/** The six numbers of a `matrix(…)`, rounded. */
const numbers = (transform: string) =>
  transform
    .slice('matrix('.length, -1)
    .split(', ')
    .map((n) => Math.round(Number(n) * 1e6) / 1e6 + 0)

test('the node’s place in the scene is its place over the canvas, in CSS pixels, whatever the resolution', () => {
  for (const resolution of [1, 2]) {
    const { stage, sign } = scene()
    const view = viewOf({ width: 400, height: 200 }, { resolution })
    const { transform } = domPlacementOf(sign, { root: stage, view })
    expect(transform.startsWith('matrix(')).toBe(true)
    expect(numbers(transform)).toEqual([0, 2, -2, 0, 100, 60])
  }
})

test('opacity is its alpha times its parents’; visible, whether it and every parent are', () => {
  const { stage, ship, sign } = scene({ alpha: 0.5 })
  sign.alpha = 0.5
  const view = viewOf({ width: 400, height: 200 })
  expect(domPlacementOf(sign, { root: stage, view })).toMatchObject({
    opacity: 0.25,
    visible: true,
  })
  ship.visible = false
  expect(domPlacementOf(sign, { root: stage, view }).visible).toBe(false)
})

test('with pixelPerfect, as the scene is zoomed and centred: at density 2 the CSS pixels are half the real ones', () => {
  const { stage, sign } = scene({
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    x: 3,
    y: 4,
  })
  const pixelPerfect = { referenceResolution: [10, 10] as const }
  const view = viewOf({ width: 35, height: 25 }, { pixelPerfect }) // zoom 2, the area at (7, 2)
  expect(
    numbers(domPlacementOf(sign, { root: stage, view }).transform),
  ).toEqual([2, 0, 0, 2, 23, 10])
  view.resolution = 2
  expect(
    numbers(domPlacementOf(sign, { root: stage, view }).transform),
  ).toEqual([1, 0, 0, 1, 11.5, 5])
})

test('drawn apart and stretched, the node lands where the pointer maps back to it', () => {
  const { stage, sign } = scene({
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    x: 3,
    y: 4,
  })
  const pixelPerfect = {
    referenceResolution: [10, 10] as const,
    cropFrame: 'stretchFill' as const,
  }
  const size = { width: 47, height: 31 }
  const view = viewOf(size, { pixelPerfect })
  view.resolution = 2 // as fitCanvas keeps it at density 2
  const [, , , , x, y] = numbers(
    domPlacementOf(sign, { root: stage, view }).transform,
  )
  const css = [size.width / 2, size.height / 2] as const
  const back = mapPosition(view)(x!, y!, ...css).map(
    (n) => Math.round(n * 1e6) / 1e6,
  )
  expect(back).toEqual([8, 4]) // the sign's own (0, 0): the ship's (3, 4) and the sign's 5
})

test('a node that isn’t under root is refused with what to do', () => {
  const view = viewOf({ width: 10, height: 10 })
  expect(() => domPlacementOf(sprite(box), { root: group(), view })).toThrow(
    "island: domPlacementOf takes a node under root; this one isn't there",
  )
})
