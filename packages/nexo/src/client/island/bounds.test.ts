/** island's bounds without a GPU: what each node covers, read from the nodes alone. */
import { describe, expect, test } from 'bun:test'
import { filter } from '../glass/filter'
import { add } from '../line/tree'
import { boundsOf, localBoundsOf, scaleToSize } from './bounds'
import { toLocal } from './coordinates'
import type { BitmapFont } from './font/bitmap-font'
import { bitmapText } from './font/bitmap-text'
import { arc, circle, ellipse, fill, graphics, rect, stroke } from './graphics'
import { group, sprite, type Node } from './nodes'
import { addParticle, particles } from './particles'
import type { QuadBackend } from './backend'
import { draw } from './draw'
import { renderer } from './renderer'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'
import { alongPath, triangles } from './triangles'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 20 }

/** The rectangle rounded to a thousandth, for turned shapes. */
const near = ({ x, y, width, height }: ReturnType<typeof boundsOf>) =>
  [x, y, width, height].map((v) => Math.round(v * 1000) / 1000 + 0)

/** `node` alone under a fresh stage, measured there. */
const alone = (node: Node, stage = group()) => {
  add(stage, node, life)
  return near(boundsOf(node, { root: stage }))
}

describe('island: what each node covers', () => {
  test('a sprite: its rectangle around the anchor, then placed', () => {
    const ship = sprite(box, { x: 100, y: 50, anchor: [0.5, 0.5] })
    expect(alone(ship)).toEqual([95, 40, 10, 20])
  })

  test('a turned sprite: the box around its turned corners, along the scene’s axes', () => {
    const ship = sprite(box, { rotation: Math.PI / 2 }) // 20 wide now, to the left of x
    expect(alone(ship)).toEqual([-20, 0, 20, 10])
  })

  test('a slanted sprite: its leaning bottom included', () => {
    const card = sprite(box, { skewX: Math.PI / 4 })
    expect(alone(card)).toEqual([0, 0, 24.142, 14.142])
  })

  test('graphics: by their triangles', () => {
    const disc = graphics({ x: 20, y: 20 })
    circle(disc, 0, 0, 10)
    fill(disc, [1, 1, 1, 1])
    const measured = alone(disc) // the flattened circle, within a quarter pixel of the curve
    ;[10, 10, 20, 20].forEach((v, i) =>
      expect(Math.abs(measured[i]! - v)).toBeLessThanOrEqual(0.25),
    )
  })

  test('a mesh and a path strip: by their points', () => {
    const shard = triangles(box, {
      positions: [0, 0, 30, 5, 5, 40],
      uvs: [0, 0, 1, 0, 0, 1],
    })
    expect(alone(shard)).toEqual([0, 0, 30, 40])
    const rope = alongPath(box, [0, 0, 50, 0], { width: 8 })
    expect(alone(rope)).toEqual([0, -4, 50, 8])
  })

  test('particles: by each particle’s quad; one with no alpha covers nothing', () => {
    const sparks = particles(box, { capacity: 4, x: 100 })
    addParticle(sparks, { x: 5, y: 5 })
    addParticle(sparks, { x: 30, y: 60, anchorX: 0.5, anchorY: 0.5 })
    addParticle(sparks, { x: 500, y: 500, alpha: 0 })
    expect(alone(sparks)).toEqual([105, 5, 30, 65])
  })

  test('a bitmap text: its laid-out block, drawn or not', () => {
    const font = {
      fontFamily: 'Test',
      signal: life.signal,
      atlas: { width: 100, height: 20 },
      glyphs: { a: { rect: [0, 0, 10, 20], offset: [0, 0], advance: 10 } },
      fontSize: 20,
      lineHeight: 24,
      base: 24,
      distanceRange: 3,
      kernings: {},
      origin: 'drawn',
    } as unknown as BitmapFont
    expect(alone(bitmapText(font, 'aaa', { x: 5 }))).toEqual([5, 0, 30, 24])
  })

  test('a group: its children together; a hidden child, or a hidden mask’s node, covers nothing', () => {
    const fleet = group({ x: 100 })
    add(fleet, sprite(box, { x: 10 }), life)
    add(fleet, sprite(box, { y: 40 }), life)
    add(fleet, sprite(box, { x: 900, visible: false }), life)
    add(fleet, group(), life) // empty: adds nothing, not a point at 0, 0
    expect(alone(fleet)).toEqual([100, 0, 20, 60])
  })

  test('nothing covered is an empty rectangle at 0, 0', () => {
    expect(alone(group({ x: 50 }))).toEqual([0, 0, 0, 0])
  })

  test('a mask cuts what is covered to its own shape; an inverse mask cuts nothing', () => {
    const lens = graphics()
    rect(lens, 5, 5, 100, 10)
    fill(lens, [1, 1, 1, 1])
    const card = sprite(box, { x: 100, mask: { node: lens } }) // the mask moves with the card
    expect(alone(card)).toEqual([105, 5, 5, 10])
    const holed = sprite(box, { mask: { node: lens, inverse: true } })
    expect(alone(holed)).toEqual([0, 0, 10, 20])
    const soft = sprite(box, { mask: { node: lens, soft: true } })
    expect(alone(soft)).toEqual([5, 5, 5, 10])
  })

  test('a negative stroke width covers the band it draws, as the same width positive (Pixi shrinks its bounds instead)', () => {
    const frame = graphics()
    rect(frame, 10, 10, 40, 20)
    stroke(frame, { fill: [1, 1, 1, 1], width: -4 })
    expect(alone(frame)).toEqual([8, 8, 44, 24])
  })

  test('filters don’t grow it, however far they spread', () => {
    const glow = sprite(box, {
      filters: [filter({ fragment: 'F', padding: 30 })],
    })
    expect(alone(glow)).toEqual([0, 0, 10, 20])
  })
})

describe('island: boundsOf and localBoundsOf', () => {
  test('boundsOf goes through every parent from root; localBoundsOf leaves out the node’s own place', () => {
    const stage = group({ x: 1000 })
    const world = group({ x: 100, scaleX: 2 })
    const fleet = group({ x: 10, y: 10 })
    add(stage, world, life)
    add(world, fleet, life)
    add(fleet, sprite(box, { x: 5 }), life)
    expect(near(boundsOf(fleet, { root: stage }))).toEqual([1130, 10, 20, 20])
    expect(near(localBoundsOf(fleet))).toEqual([5, 0, 10, 20])
  })

  test('the node asked for is measured even when hidden; hidden nodes inside it still cover nothing', () => {
    const fleet = group({ x: 50, visible: false })
    add(fleet, sprite(box), life)
    add(fleet, sprite(box, { x: 900, visible: false }), life)
    expect(alone(fleet)).toEqual([50, 0, 10, 20])
    expect(near(localBoundsOf(fleet))).toEqual([0, 0, 10, 20])
    expect(near(localBoundsOf(sprite(box, { visible: false })))).toEqual([
      0, 0, 10, 20,
    ])
  })

  test('a node outside root is refused, with what to do', () => {
    expect(() => boundsOf(sprite(box), { root: group() })).toThrow(
      "island: boundsOf takes a node under root; this one isn't there (add it, or pass the root it is under)",
    )
  })
})

describe("island: bounds as a renderer's draw cuts curves", () => {
  /** A renderer without a GPU that keeps every triangle corner a draw hands it, in real pixels. */
  function recording(options: { resolution: number; curveTolerance: number }) {
    const corners: number[] = []
    const backend = {
      ...WITHOUT_GPU_FILTERS,
      batch: () => ({}),
      addQuad: () => {},
      addTriangles: (_b: unknown, _t: unknown, t: { positions: number[] }) =>
        void corners.push(...t.positions),
      flush: () => {},
      targetSize: () => ({ width: 400, height: 400 }),
      SDF_FRAGMENT: '',
    } as unknown as QuadBackend<null>
    return { view: renderer(null, { ...life, backend, ...options }), corners }
  }

  /** `[left, top, right, bottom]` of x, y pairs. */
  const extent = (xy: number[]) => {
    const [xs, ys] = [
      xy.filter((_, i) => i % 2 === 0),
      xy.filter((_, i) => i % 2 === 1),
    ]
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }

  test('with view, boundsOf is the box of the outline that renderer draws: its curveTolerance, at its resolution', () => {
    const { view, corners } = recording({ resolution: 2, curveTolerance: 3 })
    const stage = group()
    const disc = graphics({ x: 60, y: 60, rotation: 0.3 }) // turned: its corners don't sit on the box's sides
    circle(disc, 0, 0, 40)
    fill(disc, 0xff0000)
    add(stage, disc, life)
    draw(view, stage)
    const drawn = extent(corners).map((side) => side / 2) // back to scene pixels
    const { x, y, width, height } = boundsOf(disc, { root: stage, view })
    const exact = [x, y, x + width, y + height]
    exact.forEach((side, i) => expect(side).toBeCloseTo(drawn[i]!, 9))
    const loose = near(boundsOf(disc, { root: stage })) // without view: 0.25 at scene size, rounder
    expect(loose).not.toEqual(near({ x, y, width, height }))
  })

  test('with view, localBoundsOf cuts curves at the same tolerance', () => {
    const { view } = recording({ resolution: 1, curveTolerance: 3 })
    // an arc whose top, at a quarter turn, falls between its segments' points: how near they come depends on the tolerance (a whole circle's points fall on its axes at any)
    const disc = graphics({ x: 60, y: 60 })
    arc(disc, 0, 0, 40, -0.3, -2.6, true)
    fill(disc, 0xff0000)
    const stage = group()
    add(stage, disc, life)
    const local = localBoundsOf(disc, { view })
    const placed = boundsOf(disc, { root: stage, view })
    expect(near(local)).toEqual(
      near({ ...placed, x: placed.x - 60, y: placed.y - 60 }),
    )
    expect(near(local)).not.toEqual(near(localBoundsOf(disc)))
  })
})

describe('island: toLocal from another node', () => {
  test('a point in one node’s space, seen from another’s', () => {
    const stage = group()
    const hand = group({ x: 100, rotation: Math.PI / 2 })
    const card = sprite(box, { x: 10, y: 20, scaleX: 2 })
    add(stage, hand, life)
    add(stage, card, life)
    const [x, y] = toLocal(hand, [5, 0], { root: stage, from: card }) // (20, 20) in the scene
    expect([x, y].map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([20, 80])
  })

  test('from must be under root too', () => {
    const stage = group()
    const hand = group()
    add(stage, hand, life)
    expect(() =>
      toLocal(hand, [0, 0], { root: stage, from: sprite(box) }),
    ).toThrow('island: toLocal and toGlobal take a node under root')
  })
})

describe('island: scaleToSize', () => {
  const shape = () => {
    const g = graphics({ scaleY: 3 })
    rect(g, 10, 0, 80, 40) // 80 wide, 40 high, wherever it starts
    fill(g, 0xffffff)
    return g
  }

  test('scales a node so what it covers is that wide; with a height too, that high; its own place and turn untouched', () => {
    const g = shape()
    scaleToSize(g, 240)
    expect([g.scaleX, g.scaleY]).toEqual([3, 3]) // only the width asked: its height keeps its scale
    scaleToSize(g, 40, 20)
    expect([g.scaleX, g.scaleY]).toEqual([0.5, 0.5])
    const { width, height } = localBoundsOf(g)
    expect([width * g.scaleX, height * g.scaleY]).toEqual([40, 20]) // what it covers, at its scale
  })

  test('a flipped node stays flipped; a node that covers nothing keeps a scale of 1 that way, as Pixi', () => {
    const g = shape()
    g.scaleX = -2
    scaleToSize(g, 160)
    expect(g.scaleX).toBe(-2) // 160 over 80, its sign kept
    const empty = group({ scaleX: -5, scaleY: 7 })
    scaleToSize(empty, 100, 100)
    expect([empty.scaleX, empty.scaleY]).toEqual([-1, 1])
  })

  test('a group is measured with everything in it', () => {
    const world = group()
    add(world, sprite({ width: 10, height: 10 }, { x: 0 }), {
      signal: new AbortController().signal,
    })
    add(world, sprite({ width: 10, height: 10 }, { x: 40 }), {
      signal: new AbortController().signal,
    })
    scaleToSize(world, 25)
    expect(world.scaleX).toBe(0.5) // 50 wide: from the first sprite's left to the second's right
  })

  test('a size that is not a number at or above 0 throws', () => {
    for (const wrong of [-1, Number.NaN, Infinity])
      expect(() => scaleToSize(shape(), wrong)).toThrow(
        `island: scaleToSize's width is ${wrong}; it's a number, 0 or more`,
      )
    expect(() => scaleToSize(shape(), 10, -2)).toThrow(
      "island: scaleToSize's height is -2; it's a number, 0 or more",
    )
  })
})

test('a whole circle or ellipse is cut in a multiple of 4 segments: even each way, its points on its axes, so its bounds are its full size, centred', () => {
  for (const radius of [8, 13, 50]) {
    const disc = graphics()
    circle(disc, 0, 0, radius)
    fill(disc, 0xffffff)
    const b = localBoundsOf(disc)
    expect([b.x, b.y, b.width, b.height].map((v) => +v.toFixed(9))).toEqual([
      -radius,
      -radius,
      2 * radius,
      2 * radius,
    ])
  }
  const oval = graphics()
  ellipse(oval, 0, 0, 10, 4)
  fill(oval, 0xffffff)
  const b = localBoundsOf(oval)
  expect([b.x, b.y, b.width, b.height].map((v) => +v.toFixed(9))).toEqual([
    -10, -4, 20, 8,
  ])
})
