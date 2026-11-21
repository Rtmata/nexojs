/** Render groups in a real engine: a scene drawn as a render group and walked as always, pixels read back. */
import * as cable from '../cable/index'
import { clear, readPixels, texture } from '../cable/index'
import { blur } from '../glass/index'
import { add, remove } from '../line/index'
import {
  bitmapFont,
  bitmapText,
  circle,
  draw,
  fill,
  graphics,
  group,
  radialGradient,
  rect,
  release,
  renderer,
  resourcesOf,
  sprite,
  stroke,
  text,
  triangles,
  updateRenderGroup,
  type Group,
  type Sprite,
} from './index'

const life = { signal: new AbortController().signal }

const solid = (gpu: cable.Cable, rgba: number[]) =>
  texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))

/** A 64 × 64 antialiased canvas and a renderer that counts the recordings it makes. */
function start() {
  const canvas = Object.assign(document.createElement('canvas'), {
    width: 64,
    height: 64,
  })
  const gpu = cable.cable(canvas, { ...life, antialias: true })
  const counts = { recordings: 0 }
  const backend = {
    ...cable,
    recording: (...args: Parameters<typeof cable.recording>) => (
      counts.recordings++,
      cable.recording(...args)
    ),
  }
  const view = renderer(gpu, { ...life, backend })
  const shown = (node: Group) => {
    clear(gpu, [0, 0, 0, 1])
    draw(view, node)
    return [...readPixels(gpu)]
  }
  return { gpu, view, counts, shown }
}

/**
 * A stage with a sprite under and over `world`, which holds every kind
 * of child: sprites, a gradient circle with a stroke, triangles and a
 * text inside a turned, tinted, faded group; and between them a blurred
 * square, a masked one, an added one and a cached one, which a render
 * group draws live.
 */
function sceneOf(gpu: cable.Cable, renderGroup: boolean) {
  const [red, blue, green] = [
    solid(gpu, [255, 0, 0, 255]),
    solid(gpu, [0, 0, 255, 255]),
    solid(gpu, [0, 255, 0, 255]),
  ]
  const stage = group()
  add(stage, sprite(blue, { x: 2, y: 2, width: 20, height: 20 }), life)
  const world = group({
    ...{ x: 6, y: 4, rotation: 0.2, scaleX: 1.1, scaleY: 0.9 },
    ...{ alpha: 0.85, tint: 0xffddbb, renderGroup },
  })
  const first = sprite(red, { x: 2, y: 30, width: 10, height: 10 })
  add(world, first, life)
  const inner = group({
    x: 24,
    y: 6,
    rotation: -0.3,
    alpha: 0.7,
    tint: 0xccffcc,
  })
  const shapes = graphics({ batchMode: 'batch' }) // moved into the batch walked, whatever its point count: the walked scene makes no recording
  circle(shapes, 8, 8, 8)
  fill(
    shapes,
    radialGradient({
      ...{ center: [0.5, 0.5], innerRadius: 0 },
      ...{ outerCenter: [0.5, 0.5], outerRadius: 0.5 },
      colorStops: [
        { offset: 0, color: 'white' },
        { offset: 1, color: 'teal' },
      ],
    }),
  )
  stroke(shapes, { width: 2, fill: 'orange' })
  add(inner, shapes, life)
  const mesh = triangles(green, {
    ...{ x: 18, positions: [0, 0, 12, 0, 0, 12] },
    uvs: [0, 0, 1, 0, 0, 1],
  })
  add(inner, mesh, life)
  const words = text('Ab', { y: 16, fontSize: 12, fill: 'white' })
  add(inner, words, life)
  add(world, inner, life)
  {
    // drawn live between the recordings
    const blurred = graphics({ x: 2, y: 44, filters: [blur({ strength: 2 })] })
    rect(blurred, 0, 0, 10, 6)
    fill(blurred, 'magenta')
    add(world, blurred, life)
    const hole = graphics()
    circle(hole, 6, 6, 5)
    fill(hole, 'white')
    const masked = sprite(blue, {
      ...{ x: 16, y: 40, width: 14, height: 14 },
      mask: { node: hole },
    })
    add(world, masked, life)
    const added = sprite(red, { x: 34, y: 40, width: 10, height: 10 })
    added.blendMode = 'add'
    add(world, added, life)
    const cached = group({ x: 46, y: 30, cacheAsTexture: {} })
    add(cached, sprite(green, { width: 8, height: 8 }), life)
    add(world, cached, life)
  }
  const last = sprite(green, { x: 8, y: 34, width: 30, height: 4 }) // over the live ones
  add(world, last, life)
  add(stage, world, life)
  add(stage, sprite(red, { x: 50, y: 50, width: 10, height: 10 }), life) // over the group
  return { stage, world, first, words }
}

/** How many bytes of two pictures differ, by more than `by` levels. */
const differ = (a: number[], b: number[], by = 0) =>
  a.filter((byte, i) => Math.abs(byte - b[i]!) > by).length

/** Counts, from now on, each texture, buffer and vertex array bound after `gl` deleted it. */
function freedBindsOf(gl: WebGL2RenderingContext) {
  const deleted = new Set<unknown>()
  const freedBinds = { textures: 0, buffers: 0, vertexArrays: 0 }
  const watch = <K extends keyof WebGL2RenderingContext>(
    name: K,
    seen: (object: unknown) => void,
  ) => {
    const real = (gl[name] as (...args: unknown[]) => unknown).bind(gl)
    Object.assign(gl, {
      [name]: (...args: unknown[]) => (seen(args.at(-1)), real(...args)),
    })
  }
  for (const kind of ['Texture', 'Buffer', 'VertexArray'] as const)
    watch(`delete${kind}`, (object) => deleted.add(object))
  watch('bindTexture', (o) => deleted.has(o) && freedBinds.textures++)
  watch('bindBuffer', (o) => deleted.has(o) && freedBinds.buffers++)
  watch('bindVertexArray', (o) => deleted.has(o) && freedBinds.vertexArrays++)
  return freedBinds
}

;(window as any).renderGroupTest = {
  /**
   * The scene drawn walked and as a render group: how many bytes differ,
   * how many colours it shows, and the recordings the render group made
   * (the runs before and after the four children drawn live).
   */
  asWalked() {
    const { gpu, counts, shown } = start()
    const walked = shown(sceneOf(gpu, false).stage)
    const before = counts.recordings
    const grouped = shown(sceneOf(gpu, true).stage)
    return {
      differ: differ(walked, grouped),
      painted: new Set(walked.join().match(/\d+,\d+,\d+,\d+/g)).size,
      walkedRecordings: before,
      groupRecordings: counts.recordings - before,
    }
  },
  /**
   * The render group moved, turned, scaled and faded after its first
   * draw: no recording made again, and the same pixels as the scene
   * walked in that place.
   */
  moved() {
    const { gpu, counts, shown } = start()
    const walked = sceneOf(gpu, false)
    const grouped = sceneOf(gpu, true)
    shown(grouped.stage)
    const recorded = counts.recordings
    const move = (world: Group) =>
      Object.assign(world, {
        ...{ x: 10, y: -2, rotation: 0.35, scaleX: 0.95 },
        ...{ alpha: 0.6, tint: 0xaaccff },
      })
    move(walked.world)
    move(grouped.world)
    const there = shown(grouped.stage)
    return {
      again: counts.recordings - recorded,
      // the recording is moved by the GPU, in 32-bit floats; the walked
      // scene's points by the CPU, in 64: an edge pixel may land a level
      // apart (SwiftShader: one byte, 11 against 10), so 1 is allowed
      differ: differ(shown(walked.stage), there, 1),
    }
  },
  /**
   * A child changed inside the render group: not shown until
   * `updateRenderGroup`, and then as the walked scene shows it.
   */
  explicit() {
    const { gpu, shown } = start()
    const walked = sceneOf(gpu, false)
    const grouped = sceneOf(gpu, true)
    const first = shown(grouped.stage)
    const change = (sprite: Sprite) =>
      Object.assign(sprite, { x: 30, tint: 0x00ffff })
    change(walked.first)
    change(grouped.first)
    const stale = shown(grouped.stage)
    updateRenderGroup(grouped.world)
    const updated = shown(grouped.stage)
    const changed = shown(walked.stage)
    return {
      staleDiffer: differ(first, stale),
      updatedDiffer: differ(changed, updated),
      changedFromFirst: differ(first, changed) > 0,
    }
  },
  /**
   * The render group's text released while the group is still drawn:
   * what the renderer holds after the release and after the next draw,
   * the textures and buffers bound in that draw that were already freed,
   * and how that draw differs from the walked scene.
   */
  released() {
    const { gpu, view, counts, shown } = start()
    const freedBinds = freedBindsOf(gpu.gl)
    const walked = sceneOf(gpu, false)
    const grouped = sceneOf(gpu, true)
    shown(grouped.stage)
    const drawn = resourcesOf(view)
    release(view, grouped.words)
    const freed = resourcesOf(view)
    const recorded = counts.recordings
    const after = shown(grouped.stage)
    return {
      textures: [drawn.textures, freed.textures, resourcesOf(view).textures],
      recordings: [
        drawn.recordings,
        freed.recordings,
        resourcesOf(view).recordings,
      ],
      recordedAgain: counts.recordings - recorded,
      freedBinds,
      differ: differ(shown(walked.stage), after),
    }
  } /**
   * A bitmap text of plain pixels in the render group, its font ended
   * while the group is still drawn: what the renderer holds after, and
   * the next draw, first with the text taken out of the group (recorded
   * again, nothing freed bound, as the walked scene), then with it put
   * back (the ended font throws, as when it is drawn walked).
   */,
  fontEnded() {
    const { gpu, view, counts, shown } = start()
    const freedBinds = freedBindsOf(gpu.gl)
    const ending = new AbortController()
    const drawn = bitmapFont({
      ...{ fontFamily: 'monospace', characters: '█' },
      signal: ending.signal,
    })
    const font = { ...drawn, distanceRange: null } // plain pixels: recorded, not drawn live
    const walked = sceneOf(gpu, false)
    const grouped = sceneOf(gpu, true)
    const block = bitmapText(font, '█', { x: 40, y: 4, fontSize: 12 })
    add(grouped.world, block, life)
    shown(grouped.stage)
    const before = resourcesOf(view)
    ending.abort()
    const ended = resourcesOf(view)
    remove(grouped.world, block) // no updateRenderGroup: only the font's end records the group again
    const recorded = counts.recordings
    const without = shown(grouped.stage)
    const recordedAgain = counts.recordings - recorded
    const binds = { ...freedBinds }
    add(grouped.world, block, life)
    updateRenderGroup(grouped.world)
    let thrown = ''
    try {
      shown(grouped.stage)
    } catch (error) {
      thrown = (error as Error).message
    }
    return {
      textures: [before.textures, ended.textures],
      recordings: [before.recordings, ended.recordings],
      recordedAgain,
      freedBinds: binds,
      differ: differ(shown(walked.stage), without),
      thrown,
    }
  },
}
