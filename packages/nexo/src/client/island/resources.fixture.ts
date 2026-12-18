/** What a renderer holds on a real GPU: counted as it is made and freed. */
import * as cable from '../cable/index'
import { readPixels, texture } from '../cable/index'
import { add } from '../line/index'
import {
  addParticle,
  draw,
  erase,
  fill,
  graphics,
  group,
  linearGradient,
  particles,
  radialGradient,
  rect,
  release,
  renderer,
  resourcesOf,
  smoothGraphics,
  sprite,
  text,
  type FillStyle,
} from './index'

const life = { signal: new AbortController().signal }

/**
 * A renderer of its own, ended by `end`, on a 64 × 64 canvas, through a
 * backend that keeps what it makes for nodes: its GL objects are then
 * asked whether they still exist.
 */
function start() {
  const canvas = Object.assign(document.createElement('canvas'), {
    width: 64,
    height: 64,
  })
  const gpu = cable.cable(canvas, life)
  const end = new AbortController()
  const made: object[] = []
  const keeping =
    <A extends unknown[], R>(make: (...a: A) => R, gl: (r: R) => object[]) =>
    (...a: A) => {
      const r = make(...a)
      made.push(...gl(r))
      return r
    }
  const backend = {
    ...cable,
    texture: keeping(cable.texture, (t) => [t.handle]),
    recording: keeping(cable.recording, (r) => [
      r.vertexArray,
      r.vertexBuffer,
      r.indexBuffer,
    ]),
    framebuffer: keeping(cable.framebuffer, (f) => [
      f.handle,
      f.texture.handle,
    ]),
    particleBuffers: keeping(cable.particleBuffers, (p) => [
      p.vertexArray,
      p.frames,
    ]),
  }
  const view = renderer(gpu, { signal: end.signal, backend })
  /** How many of the GL objects made so far still exist, each asked by its own kind. */
  const alive = () => {
    const { gl } = gpu
    const exists = (o: object) =>
      o instanceof WebGLTexture
        ? gl.isTexture(o)
        : o instanceof WebGLBuffer
          ? gl.isBuffer(o)
          : o instanceof WebGLFramebuffer
            ? gl.isFramebuffer(o)
            : gl.isVertexArray(o as WebGLVertexArrayObject)
    return made.filter(exists).length
  }
  return { gpu, view, end, alive, made }
}

/** One of each thing a renderer makes for a node: a text, a gradient, a graphics kept on the GPU, particles and a cached group. */
function scene(gpu: cable.Cable) {
  const red = texture(
    gpu,
    new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1),
  )
  const stage = group()
  const label = text('A', { fontSize: 16, fill: 'white' })
  add(stage, label, life)
  const shade = graphics({ y: 20 })
  rect(shade, 0, 0, 24, 8)
  fill(
    shade,
    linearGradient({
      start: [0, 0],
      end: [1, 0],
      colorStops: [
        { offset: 0, color: 'yellow' },
        { offset: 1, color: 'purple' },
      ],
    }),
  )
  add(stage, shade, life)
  const kept = graphics({ x: 30, batchMode: 'no-batch' })
  rect(kept, 0, 0, 12, 12)
  fill(kept, 'orange')
  add(stage, kept, life)
  const sparks = particles(red, { capacity: 2, y: 40 })
  addParticle(sparks, { x: 0, y: 0, scaleX: 8, scaleY: 8 })
  add(stage, sparks, life)
  const cached = group({ x: 40, y: 40, cacheAsTexture: {} })
  add(cached, sprite(red, { width: 8, height: 8 }), life)
  add(stage, cached, life)
  return { stage, label, kept, cached }
}

;(window as any).resourcesTest = {
  /** The counts after each step: drawn, a text grown, a graphics at a second size, a cache turned off, the renderer ended. */
  counted() {
    const { gpu, view, end } = start()
    const { stage, label, kept, cached } = scene(gpu)
    const before = resourcesOf(view)
    draw(view, stage)
    const drawn = resourcesOf(view)
    label.content = 'A longer text'
    draw(view, stage)
    const grown = resourcesOf(view)
    kept.scaleX = 2
    draw(view, stage)
    const twoSizes = resourcesOf(view)
    cached.cacheAsTexture = null
    draw(view, stage)
    const uncached = resourcesOf(view)
    end.abort()
    return {
      before,
      drawn,
      grown,
      twoSizes,
      uncached,
      ended: resourcesOf(view),
    }
  },
  /**
   * A group of one of each, its mask a graphics kept on the GPU, released
   * and drawn again: the counts and the GL objects alive at each step,
   * and whether the two drawings are the same.
   */
  released() {
    const { gpu, view, alive } = start()
    const { stage } = scene(gpu)
    const shape = graphics({ batchMode: 'no-batch' })
    rect(shape, 0, 0, 60, 60)
    fill(shape, 'white')
    stage.mask = { node: shape }
    const shown = () => {
      cable.clear(gpu, [0, 0, 0, 1])
      draw(view, stage)
      return [...readPixels(gpu)]
    }
    const first = shown()
    const drawn = { counts: resourcesOf(view), alive: alive() }
    release(view, stage)
    const freed = { counts: resourcesOf(view), alive: alive() }
    const again = shown()
    const differ = first.filter((byte, i) => byte !== again[i]).length
    const painted = new Set(first.join().match(/\d+,\d+,\d+,\d+/g)).size
    return { drawn, freed, redrawn: resourcesOf(view), differ, painted }
  },
  /**
   * One rectangle filled with a new gradient each frame, ten frames for
   * each way it changes: the gradient strips the renderer holds after
   * each. Only new stops paint a new strip: a gradient moved, turned,
   * grown, wrapped otherwise, or linear instead of radial reads the same.
   */
  gradients() {
    const { gpu, view, end } = start()
    const shape = graphics()
    const frames = (each: (frame: number) => FillStyle) => {
      for (let frame = 0; frame < 10; frame++) {
        erase(shape)
        rect(shape, 0, 0, 64, 64)
        fill(shape, each(frame))
        cable.clear(gpu, [0, 0, 0, 1])
        draw(view, shape)
      }
      return resourcesOf(view).gradients
    }
    const colorStops = [
      { offset: 0, color: 'white' },
      { offset: 0.4, color: 'orange' },
      { offset: 1, color: 'black' },
    ]
    const turn = (angle: number, scale: number, x: number, y: number) => {
      const [cos, sin] = [scale * Math.cos(angle), scale * Math.sin(angle)]
      return [cos, sin, -sin, cos, x, y] as const
    }
    const spotlight = (frame: number, scale: number) =>
      radialGradient({
        center: [20 + frame * 3.7, 30],
        innerRadius: 4 * scale,
        outerCenter: [20 + frame * 3.7, 30],
        outerRadius: 24 * scale,
        colorStops,
        textureSpace: 'global',
      })
    const counts = {
      moved: frames((frame) => spotlight(frame, 1)),
      grown: frames((frame) => spotlight(frame, 1 + frame * 0.37)),
      // its focus off the centre, both moved by numbers that aren't round
      focalMoved: frames((frame) =>
        radialGradient({
          center: [0.3 + frame * 0.1, 0.4],
          innerRadius: 0.05,
          outerCenter: [0.45 + frame * 0.1, 0.5],
          outerRadius: 0.4,
          colorStops,
        }),
      ),
      focalTurnedAndGrown: frames((frame) =>
        radialGradient({
          center: [0.3, 0.4],
          innerRadius: 0.05,
          outerCenter: [0.45, 0.5],
          outerRadius: 0.4,
          colorStops,
          matrix: turn(frame * 0.3, 1 + frame * 0.2, frame * 0.01, 0),
        }),
      ),
      linearMovedAndTurned: frames((frame) =>
        linearGradient({
          start: [frame * 0.13, 0],
          end: [1 + frame * 0.13, frame * 0.21],
          colorStops,
          matrix: turn(frame * 0.4, 1, 0, frame * 0.05),
        }),
      ),
      // the same colours written another way, along another line
      linearSameLook: frames((frame) =>
        linearGradient({
          start: [0, frame],
          end: [5, frame],
          colorStops: [
            { offset: 0, color: '#fff' },
            { offset: 0.4, color: 0xffa500 },
            { offset: 1, color: 'rgb(0 0 0)' },
          ],
        }),
      ),
      linearOtherStops: frames(() =>
        linearGradient({
          start: [0, 0],
          end: [1, 0],
          colorStops: [
            { offset: 0, color: 'white' },
            { offset: 0.6, color: 'orange' },
            { offset: 1, color: 'black' },
          ],
        }),
      ),
      linearRepeated: frames(() =>
        linearGradient({
          start: [0, 0],
          end: [1, 0],
          colorStops,
          wrapMode: 'repeat',
        }),
      ),
    }
    end.abort()
    return counts
  },
  /** A gradient whose colours change every frame, for 1000 frames, batched or kept on the GPU (recorded again each frame): the strips the renderer holds after. */
  animatedColours(batchMode: 'auto' | 'no-batch' = 'auto') {
    const { gpu, view, end } = start()
    const shape = graphics({ batchMode })
    for (let frame = 0; frame < 1000; frame++) {
      erase(shape)
      rect(shape, 0, 0, 64, 64)
      const pulse = [1, 1, 1, frame / 1000] as const
      fill(
        shape,
        linearGradient({
          start: [0, 0],
          end: [1, 0],
          colorStops: [
            { offset: 0, color: pulse },
            { offset: 1, color: 'black' },
          ],
        }),
      )
      cable.clear(gpu, [0, 0, 0, 1])
      draw(view, shape)
    }
    const held = resourcesOf(view).gradients
    end.abort()
    return held
  },
  /** 300 small graphics, each with a gradient of its own, drawn twice: the strips painted in the second draw. */
  manyGradientsDrawnAgain() {
    const { gpu, view, end, made } = start()
    const stage = group()
    for (let i = 0; i < 300; i++) {
      const bar = graphics({ x: i % 64, y: Math.floor(i / 64) })
      rect(bar, 0, 0, 1, 1)
      fill(
        bar,
        linearGradient({
          start: [0, 0],
          end: [1, 0],
          colorStops: [
            { offset: 0, color: `rgb(${i % 256} 0 ${i >> 8})` },
            { offset: 1, color: 'white' },
          ],
        }),
      )
      add(stage, bar, life)
    }
    cable.clear(gpu, [0, 0, 0, 1])
    draw(view, stage)
    const before = made.length
    draw(view, stage)
    end.abort()
    return made.length - before
  },
  /** One batched smooth node with 257 fills, each a gradient of its own: what drawing it throws, or null. */
  manyGradientsInOneSmoothNode() {
    const { gpu, view, end } = start()
    const shapes = smoothGraphics({ batchMode: 'batch' })
    for (let i = 0; i < 257; i++) {
      rect(shapes, i % 64, Math.floor(i / 64), 1, 1)
      fill(
        shapes,
        linearGradient({
          start: [0, 0],
          end: [1, 0],
          colorStops: [
            { offset: 0, color: `rgb(${i % 256} 0 ${i >> 8})` },
            { offset: 1, color: 'white' },
          ],
        }),
      )
    }
    cable.clear(gpu, [0, 0, 0, 1])
    try {
      draw(view, shapes)
      return null
    } catch (error) {
      return (error as Error).message
    } finally {
      end.abort()
    }
  },
  /**
   * Gradients read by what is drawn without asking for them again: a
   * render group's recording, a graphics kept on the GPU, a batched
   * smooth node's shapes. Drawn, then 300 other gradients drawn, more
   * than the renderer keeps, then drawn again: how many bytes differ,
   * and how many were painted.
   */
  recordedAfterManyGradients() {
    const { gpu, view, end } = start()
    const across = (from: string, to: string) =>
      linearGradient({
        start: [0, 0],
        end: [1, 0],
        colorStops: [
          { offset: 0, color: from },
          { offset: 1, color: to },
        ],
      })
    const stage = group()
    const recorded = group({ renderGroup: true })
    const inGroup = graphics()
    rect(inGroup, 0, 0, 64, 20)
    fill(inGroup, across('red', 'blue'))
    add(recorded, inGroup, life)
    const kept = graphics({ y: 22, batchMode: 'no-batch' })
    rect(kept, 0, 0, 64, 20)
    fill(kept, across('lime', 'red'))
    const smooth = smoothGraphics({ y: 44 })
    rect(smooth, 0, 0, 64, 20)
    fill(smooth, across('blue', 'yellow'))
    add(stage, recorded, life)
    add(stage, kept, life)
    add(stage, smooth, life)
    const shown = () => {
      cable.clear(gpu, [0, 0, 0, 1])
      draw(view, stage)
      return [...readPixels(gpu)]
    }
    const first = shown()
    const passing = graphics()
    for (let i = 0; i < 300; i++) {
      erase(passing)
      rect(passing, 0, 0, 1, 1)
      fill(passing, across(`rgb(${i % 256} 0 ${i >> 8})`, 'white'))
      draw(view, passing)
    }
    const again = shown()
    end.abort()
    const differ = first.filter((byte, i) => byte !== again[i]).length
    const painted = new Set(first.join().match(/\d+,\d+,\d+,\d+/g)).size
    return { differ, painted }
  },
}
