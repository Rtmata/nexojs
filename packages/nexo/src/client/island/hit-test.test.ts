/**
 * island's hit test, toLocal/toGlobal and mapPosition without a GPU:
 * shapes tested through line's walk (`hitPath`), as `events` runs it.
 */
import { describe, expect, test } from 'bun:test'
import { hitPath } from '../line/hit'
import { add } from '../line/tree'
import type { Flush, PixelGrid, QuadBackend } from './backend'
import { toGlobal, toLocal } from './coordinates'
import {
  circle,
  cut,
  fill,
  graphics,
  rect,
  roundRect,
  stroke,
} from './graphics'
import { draw } from './draw'
import { hitTest, hitTestOf, mapPosition } from './hit-test'
import { group, sprite, type Node } from './nodes'
import { particles, addParticle } from './particles'
import { renderer } from './renderer'
import { text } from './text'
import { triangles } from './triangles'
import { DEFAULT_CURVE_TOLERANCE } from './vector/mesh'
import { WITHOUT_GPU_FILTERS } from './test-backend.fixture'

const life = { signal: new AbortController().signal }
const box = { width: 10, height: 10 }

/** Whether (x, y) in the scene hits `node`, alone under a passive stage. */
function hits(node: Node, x: number, y: number): boolean {
  const stage = group()
  node.eventMode = 'static'
  stage.children.push(node) // a fresh stage each time: line's add would refuse a node already in one
  return hitPath(stage, x, y, hitTest).path.at(-1) === node
}

describe('island: what each node is hit by', () => {
  test('a sprite: its rectangle around the anchor, turned and scaled with it', () => {
    const coin = sprite(box, { x: 50, y: 50, anchor: [0.5, 0.5] })
    expect([
      hits(coin, 50, 50),
      hits(coin, 45, 45),
      hits(coin, 44, 50),
    ]).toEqual([true, true, false])
    const turned = sprite(box, {
      x: 50,
      y: 50,
      rotation: Math.PI / 2,
      scaleX: 3,
    }) // 30 wide, turned to point down
    expect([
      hits(turned, 45, 75),
      hits(turned, 55, 75),
      hits(turned, 70, 52),
    ]).toEqual([true, false, false])
  })

  test('an edge is hit as the GPU paints it, the top-left rule: a point on a left or top edge hits, on a right or bottom one misses, on the edge its two triangles share it hits', () => {
    const card = sprite(box, { x: 20, y: 20 }) // 20 to 30 each way
    const tile = graphics({ x: 20, y: 20 })
    rect(tile, 0, 0, 10, 10)
    fill(tile, [1, 0, 0, 1])
    for (const node of [card, tile])
      expect([
        hits(node, 20, 25), // left edge
        hits(node, 25, 20), // top edge
        hits(node, 20, 20), // top left corner
        hits(node, 25, 25), // the diagonal both triangles share
        hits(node, 30, 25), // right edge
        hits(node, 25, 30), // bottom edge
        hits(node, 30, 30), // bottom right corner
        hits(node, 30, 20), // top right corner
      ]).toEqual([true, true, true, true, false, false, false, false])
  })

  test('a sprite scaled to nothing covers no pixel, so nothing hits it, even on the line it shrank to', () => {
    const flat = sprite(box, { x: 50, y: 50, scaleX: 0 })
    const gone = sprite(box, { x: 50, y: 50, scaleX: 0, scaleY: 0 })
    expect([hits(flat, 50, 55), hits(gone, 10, 10)]).toEqual([false, false])
  })

  test('a slanted sprite: its slanted rectangle', () => {
    const card = sprite(box, { x: 50, y: 50, skewX: Math.PI / 4 }) // its bottom leans right
    expect([hits(card, 58.5, 53.5), hits(card, 51, 57)]).toEqual([true, false])
  })

  test('graphics: by their triangles, so a circle’s corner and a cut hole miss', () => {
    const disc = graphics({ x: 20, y: 20 })
    circle(disc, 0, 0, 10)
    fill(disc, [1, 0, 0, 1])
    expect([
      hits(disc, 20, 20),
      hits(disc, 28, 20),
      hits(disc, 28, 28),
    ]).toEqual([true, true, false])
    const frame = graphics()
    rect(frame, 0, 0, 30, 30)
    fill(frame, [1, 1, 1, 1])
    rect(frame, 10, 10, 10, 10)
    cut(frame)
    expect([hits(frame, 5, 5), hits(frame, 15, 15)]).toEqual([true, false])
  })

  test('a stroke counts where it is drawn, not inside it', () => {
    const ring = graphics()
    circle(ring, 50, 50, 20)
    stroke(ring, { fill: [1, 1, 1, 1], width: 4 })
    expect([
      hits(ring, 50, 50),
      hits(ring, 70, 50),
      hits(ring, 75, 50),
    ]).toEqual([false, true, false])
  })

  test('a negative stroke width counts the band it draws, as the same width positive; a rounded rectangle’s stroke too', () => {
    const ring = graphics()
    circle(ring, 50, 50, 20)
    stroke(ring, { fill: [1, 1, 1, 1], width: -4 })
    expect([
      hits(ring, 50, 50),
      hits(ring, 70, 50),
      hits(ring, 71.5, 50),
      hits(ring, 75, 50),
    ]).toEqual([false, true, true, false])
    const card = graphics()
    roundRect(card, 10, 10, 40, 40, 8)
    stroke(card, { fill: [1, 1, 1, 1], width: -6 }) // Pixi's hit test finds nothing in a rounded rectangle's stroke
    expect([
      hits(card, 30, 30),
      hits(card, 30, 10),
      hits(card, 30, 7.5),
    ]).toEqual([false, true, true])
  })

  test('a mesh: its triangles', () => {
    const shard = triangles(box, {
      positions: [0, 0, 20, 0, 0, 20],
      uvs: [0, 0, 1, 0, 0, 1],
    })
    expect([hits(shard, 5, 5), hits(shard, 15, 15)]).toEqual([true, false])
  })

  test('text: its measured rectangle around the anchor', () => {
    const title = text('Arcade', { anchor: [1, 0], width: 60, height: 20 }) // as a draw measured it
    expect([hits(title, -30, 10), hits(title, 30, 10)]).toEqual([true, false])
  })

  test('particles: never by themselves, as in Pixi; by a hitArea when given', () => {
    const sparks = particles(box, { capacity: 4 })
    addParticle(sparks, { x: 5, y: 5 })
    expect(hits(sparks, 5, 5)).toBe(false)
    sparks.hitArea = {
      contains: (x, y) => x >= 0 && x < 100 && y >= 0 && y < 100,
    }
    expect(hits(sparks, 5, 5)).toBe(true)
  })

  test('a mask hides what is outside it from the pointer too', () => {
    const lens = graphics()
    circle(lens, 5, 5, 5)
    fill(lens, [1, 1, 1, 1])
    const card = sprite(box, { x: 100, mask: { node: lens } })
    expect([hits(card, 105, 5), hits(card, 100.5, 0.5)]).toEqual([true, false])
  })
})

describe('island: hitTestOf, curves hit as a renderer draws them', () => {
  /**
   * A renderer without a GPU on a 400 × 400 target that keeps, for each
   * flush, every triangle corner a draw handed it (a quad as two
   * triangles), in real pixels, the grid it snaps them to and its target.
   */
  function recording(options: object) {
    type Flushed = {
      corners: number[]
      grid: PixelGrid | undefined
      target: { texture: { width: number; height: number } } | undefined
    }
    const flushes: Flushed[] = []
    let corners: number[] = []
    const backend = {
      ...WITHOUT_GPU_FILTERS,
      batch: () => ({ draw: {} }),
      addQuad: (_b: unknown, _t: unknown, quad: { corners: number[] }) => {
        const [ax, ay, bx, by, cx, cy, dx, dy] = quad.corners as number[]
        corners.push(ax!, ay!, bx!, by!, cx!, cy!, ax!, ay!, cx!, cy!, dx!, dy!)
      },
      addTriangles: (_b: unknown, _t: unknown, t: { positions: number[] }) =>
        void corners.push(...t.positions),
      flush: (batch: { draw: Flush }) => {
        const target = batch.draw.target as Flushed['target']
        flushes.push({ corners, grid: batch.draw.pixelGrid, target })
        corners = []
      },
      targetSize: () => ({ width: 400, height: 400 }),
      SDF_FRAGMENT: '',
    } as unknown as QuadBackend<null>
    const view = renderer(null, { ...life, backend, ...options })
    return { view, flushes }
  }

  /** The corners as the GPU snaps them to `grid` (its shader's rounding). */
  function snappedTo(corners: number[], grid: PixelGrid | undefined) {
    if (!grid) return corners
    const { size, origin } = grid
    return corners.map((side, i) => {
      const o = origin[i % 2]!
      return Math.floor((side - o) / size + 0.5) * size + o
    })
  }

  /** Whether (x, y) is in any of the triangles (three x, y pairs each), edges included. */
  function inTriangles(xy: number[], x: number, y: number): boolean {
    for (let i = 0; i + 5 < xy.length; i += 6) {
      const [ax, ay, bx, by, cx, cy] = xy.slice(i, i + 6) as number[]
      const sides = [
        (bx! - ax!) * (y - ay!) - (by! - ay!) * (x - ax!),
        (cx! - bx!) * (y - by!) - (cy! - by!) * (x - bx!),
        (ax! - cx!) * (y - cy!) - (ay! - cy!) * (x - cx!),
      ]
      if (sides.every((d) => d >= 0) || sides.every((d) => d <= 0)) return true
    }
    return false
  }

  test("a pointer just inside or outside a circle's drawn rim hits as its triangles show: the renderer's curveTolerance, at its resolution", () => {
    const { view, flushes } = recording({ resolution: 2, curveTolerance: 3 })
    const disc = graphics({ x: 60, y: 60, eventMode: 'static' })
    circle(disc, 0, 0, 40)
    fill(disc, [1, 0, 0, 1])
    const stage = group()
    stage.children.push(disc)
    draw(view, stage)
    const corners = flushes.flatMap((flush) => flush.corners)
    const drawn = corners.map((side) => side / 2) // back to scene pixels
    // two neighbouring corners of the drawn rim: between them, the rim is a straight segment
    const rim = [
      ...new Set(
        drawn
          .flatMap((_, i) =>
            i % 2 === 0 ? [[drawn[i]! - 60, drawn[i + 1]! - 60]] : [],
          )
          .filter(([dx, dy]) => Math.abs(Math.hypot(dx!, dy!) - 40) < 1e-6)
          .map(([dx, dy]) => Math.atan2(dy!, dx!)),
      ),
    ].sort((a, b) => a - b)
    const [a, b] = [rim[0]!, rim[1]!]
    const segment = 40 * Math.cos((b - a) / 2) // how far its middle is from the centre
    const at = (r: number): [number, number] => [
      60 + r * Math.cos((a + b) / 2),
      60 + r * Math.sin((a + b) / 2),
    ]
    const [inside, outside] = [at(segment - 0.05), at(segment + 0.05)]
    expect([
      inTriangles(drawn, ...inside),
      inTriangles(drawn, ...outside),
    ]).toEqual([true, false])
    const hits = (test: typeof hitTest, [x, y]: [number, number]) =>
      hitPath<Node>(stage, x, y, test).path.at(-1) === disc
    const exact = hitTestOf(view)
    expect([hits(exact, inside), hits(exact, outside)]).toEqual([true, false])
    expect(hits(hitTest, outside)).toBe(true) // plain hitTest: 0.25 at scene size, rounder than what shows
    view.curveTolerance = DEFAULT_CURVE_TOLERANCE // read on each test, as a draw reads it
    expect(hits(exact, outside)).toBe(true)
  })

  test('with snapping on, a pointer just inside or outside a snapped edge hits as the drawn pixels show: roundPixels, and pixelPerfect’s pixelSnapping', () => {
    const settings = [
      { root: [2, 0, 0], options: { resolution: 2, roundPixels: true } },
      {
        root: [4, 20, 20], // a 90 × 90 reference on 400 × 400: zoom 4, its area at (20, 20); whole reference pixels
        options: {
          pixelPerfect: {
            referenceResolution: [90, 90],
            gridSnapping: 'pixelSnapping',
          },
        },
      },
      {
        root: [3, 20, 20], // a 120 × 120 reference: zoom 3 at (20, 20); whole target pixels, a third of a reference pixel
        options: {
          pixelPerfect: { referenceResolution: [120, 120] },
          roundPixels: true,
        },
      },
    ] as const
    for (const { root, options } of settings) {
      const coin = sprite(box, { x: 10.3, y: 20.7, scaleX: 1.07 })
      const disc = graphics({ x: 40.35, y: 20.6 })
      circle(disc, 0, 0, 6.3)
      fill(disc, [1, 0, 0, 1])
      for (const node of [coin, disc]) {
        node.eventMode = 'static'
        const { view, flushes } = recording(options)
        const stage = group()
        stage.children.push(node)
        draw(view, stage)
        // the corners where the GPU snaps them, back in scene pixels
        const [{ corners, grid }] = flushes as [(typeof flushes)[number]]
        const [k, x0, y0] = root
        const drawn = snappedTo(corners, grid).map(
          (side, i) => (side - (i % 2 === 0 ? x0 : y0)) / k,
        )
        // every point of a fine lattice around the node, none on a snapped edge: hit exactly where drawn
        const exact = hitTestOf(view)
        const [left, top] = node === coin ? [8, 18] : [32, 12]
        const missed: number[][] = []
        for (let x = left + 0.05; x < left + 16; x += 0.2)
          for (let y = top + 0.05; y < top + 16; y += 0.2) {
            const hit = hitPath<Node>(stage, x, y, exact).path.at(-1) === node
            if (hit !== inTriangles(drawn, x, y)) missed.push([x, y])
          }
        expect(missed).toEqual([])
      }
    }
  })

  test('inside a cached node, a pointer hits as the drawn pixels show: shapes at the cache’s resolution, snapped to whole texture pixels, seen through its snapped quad; a cache inside another through both', () => {
    const settings = [
      { root: [2, 0, 0], options: { resolution: 2, roundPixels: true } },
      {
        root: [4, 20, 20], // a 90 × 90 reference on 400 × 400: zoom 4, its area at (20, 20); whole reference pixels
        options: {
          pixelPerfect: {
            referenceResolution: [90, 90],
            gridSnapping: 'pixelSnapping',
          },
        },
      },
    ] as const
    for (const { root, options } of settings)
      for (const nested of [false, true]) {
        const coin = sprite(box, { x: 1.3, y: 2.6, scaleX: 1.07 })
        const disc = graphics({ x: 18.35, y: 9.6 })
        circle(disc, 0, 0, 6.3)
        fill(disc, [1, 0, 0, 1])
        const hud = group({
          x: 10.3,
          y: 20.7,
          scaleX: 1.13,
          cacheAsTexture: { resolution: 1.5 }, // coarser than the target: its own pixels show
        })
        hud.children.push(coin, disc)
        for (const node of [coin, disc]) node.eventMode = 'static'
        const stage = group()
        if (!nested) stage.children.push(hud)
        else {
          // drawn into a cache at the resolution of where it shows, itself a little off the grid
          const panel = group({ x: 0.45, y: -0.3, cacheAsTexture: {} })
          panel.children.push(hud)
          stage.children.push(panel)
        }
        const { view, flushes } = recording(options)
        draw(view, stage)
        // each texture and the target, with what went in, snapped as the GPU snaps it; the innermost first
        const into = flushes
          .filter((flush) => flush.corners.length)
          .map((flush) => ({
            ...flush,
            corners: snappedTo(flush.corners, flush.grid),
          }))
        expect(into.length).toBe(nested ? 3 : 2)
        const [k, x0, y0] = root
        const drawnOn = (x: number, y: number) => {
          let [px, py] = [x * k + x0, y * k + y0] // target pixels
          for (let out = into.length - 1; out > 0; out--) {
            // the quad drawn there shows the next texture in: a quad that isn't turned, its first triangle's corners span it
            const [qx0, qy0, qx1, , , qy1] = into[out]!.corners
            if (px < qx0! || px > qx1! || py < qy0! || py > qy1!) return false
            const { width, height } = into[out - 1]!.target!.texture
            px = ((px - qx0!) / (qx1! - qx0!)) * width // the texture pixel shown there
            py = ((py - qy0!) / (qy1! - qy0!)) * height
          }
          return inTriangles(into[0]!.corners, px, py)
        }
        // every point of a fine lattice over the cache: a node is hit exactly where it is drawn
        const exact = hitTestOf(view)
        const missed: number[][] = []
        for (let x = 9.05; x < 46; x += 0.2)
          for (let y = 19.05; y < 42; y += 0.2) {
            const hit = hitPath<Node>(stage, x, y, exact).path.at(-1)
            if (!!hit !== drawnOn(x, y)) missed.push([x, y])
          }
        expect(missed).toEqual([])
      }
  })
})

describe('island: hitTestOf, a cached node in a mask', () => {
  /**
   * A 100 × 100 sprite masked by a group holding a circle of 50 round its
   * middle, the group cached at a twentieth: in its texture the circle is
   * seven segments, whose sides sit 45 from the middle, where the drawn
   * one, at the target's resolution, reaches nearly 50.
   */
  function maskedByCache(soft: boolean) {
    const lens = graphics()
    circle(lens, 50, 50, 50)
    fill(lens, [1, 1, 1, 1])
    const shade = group({ cacheAsTexture: { resolution: 0.05 } })
    shade.children.push(lens)
    const card = sprite({ width: 100, height: 100 })
    card.mask = { node: shade, soft }
    card.eventMode = 'static'
    const stage = group()
    stage.children.push(card)
    const view = renderer(null, {
      ...life,
      backend: {
        ...WITHOUT_GPU_FILTERS,
        targetSize: () => ({ width: 400, height: 400 }),
      } as unknown as QuadBackend<null>,
    })
    // 47 from the middle, between two of the cache's corners: inside the drawn circle, outside the cached one
    const angle = Math.PI / 7
    const [x, y] = [50 + 47 * Math.cos(angle), 50 + 47 * Math.sin(angle)]
    return hitPath<Node>(stage, x, y, hitTestOf(view)).path.at(-1) === card
  }

  test('a stencil mask draws what it holds as it is, its caches skipped: the pointer is tested so', () => {
    expect(maskedByCache(false)).toBe(true)
  })

  test('a soft mask draws its picture as any node, its caches used: the pointer is tested in them', () => {
    expect(maskedByCache(true)).toBe(false)
  })

  test('a mask that is also a child of the node it masks: drawn in its place with its cache, a mask without', () => {
    const lens = graphics({ eventMode: 'static' })
    circle(lens, 50, 50, 50)
    fill(lens, [1, 1, 1, 1])
    const shade = group({ cacheAsTexture: { resolution: 0.05 } })
    shade.children.push(lens)
    const picture = sprite({ width: 100, height: 100 }, { eventMode: 'static' })
    const card = group()
    card.children.push(picture, shade)
    card.mask = { node: shade }
    const stage = group()
    stage.children.push(card)
    const view = renderer(null, {
      ...life,
      backend: {
        ...WITHOUT_GPU_FILTERS,
        targetSize: () => ({ width: 400, height: 400 }),
      } as unknown as QuadBackend<null>,
    })
    // inside the drawn circle, outside the cached one: the mask keeps the picture, the lens in its cache misses
    const angle = Math.PI / 7
    const [x, y] = [50 + 47 * Math.cos(angle), 50 + 47 * Math.sin(angle)]
    expect(hitPath<Node>(stage, x, y, hitTestOf(view)).path.at(-1)).toBe(
      picture,
    )
  })
})

describe('island: toLocal and toGlobal', () => {
  test('a point goes into a node through its parents, and back out', () => {
    const stage = group({ x: 100 })
    const ship = sprite(box, { x: 10, y: 20, rotation: Math.PI / 2, scaleX: 2 })
    add(stage, ship, life)
    const [x, y] = toGlobal(ship, [5, 0], { root: stage })
    expect([x, y].map(Math.round)).toEqual([110, 30])
    expect(
      toLocal(ship, [x, y], { root: stage }).map(
        (v) => Math.round(v * 1e6) / 1e6,
      ),
    ).toEqual([5, 0])
  })

  test('a slanted node: its leaning axis taken in and out', () => {
    const stage = group()
    const card = sprite(box, { x: 10, skewX: Math.PI / 6 })
    add(stage, card, life)
    const near = (point: [number, number]) =>
      point.map((v) => Math.round(v * 1e6) / 1e6)
    expect(near(toGlobal(card, [0, 10], { root: stage }))).toEqual([
      15, 8.660254,
    ])
    expect(near(toLocal(card, [15, 8.660254], { root: stage }))).toEqual([
      0, 10,
    ])
  })

  test('a node outside root is refused, with what to do', () => {
    expect(() => toLocal(sprite(box), [0, 0], { root: group() })).toThrow(
      "island: toLocal and toGlobal take a node under root; this one isn't there (add it, or pass the root it is under)",
    )
  })
})

describe('island: mapPosition, from the canvas to the scene', () => {
  /** A renderer on a target `width × height` real pixels. */
  const onTarget = (width: number, height: number, more = {}) =>
    renderer(null, {
      ...life,
      backend: {
        ...WITHOUT_GPU_FILTERS,
        targetSize: () => ({ width, height }),
      } as unknown as QuadBackend<null>,
      ...more,
    })

  test('resolution: a CSS pixel is a scene pixel, whatever the real pixels', () => {
    const map = mapPosition(onTarget(200, 100, { resolution: 2 }))
    expect(map(50, 25, 100, 50)).toEqual([50, 25])
  })

  test('pixelPerfect: the zoom and the centred area (10 × 10 on 35 × 25: zoom 2 at 7, 2)', () => {
    const map = mapPosition(
      onTarget(35, 25, { pixelPerfect: { referenceResolution: [10, 10] } }),
    )
    expect(map(9, 4, 35, 25)).toEqual([1, 1])
    expect(map(9, 4, 70, 50)).toEqual([-1.25, 0]) // the canvas shown at twice its size
  })

  test('pixelPerfect drawn apart and stretched: stretchFill’s 25 × 25 at (5, 0) is the 10 × 10 scene', () => {
    const map = mapPosition(
      onTarget(35, 25, {
        pixelPerfect: {
          referenceResolution: [10, 10],
          cropFrame: 'stretchFill',
        },
      }),
    )
    expect(map(5, 0, 35, 25)).toEqual([0, 0])
    expect(map(17.5, 12.5, 35, 25)).toEqual([5, 5])
    expect(map(30, 25, 35, 25)).toEqual([10, 10])
  })
})
