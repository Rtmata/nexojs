/** What a renderer holds on a real GPU: counted as it is made and freed. */
import * as cable from '../cable/index'
import { texture } from '../cable/index'
import { add } from '../line/index'
import {
  addParticle,
  draw,
  fill,
  graphics,
  group,
  linearGradient,
  particles,
  rect,
  renderer,
  resourcesOf,
  sprite,
  text,
} from './index'

const life = { signal: new AbortController().signal }

/** A renderer of its own, ended by `end`, on a 64 × 64 canvas. */
function start() {
  const canvas = Object.assign(document.createElement('canvas'), {
    width: 64,
    height: 64,
  })
  const gpu = cable.cable(canvas, life)
  const end = new AbortController()
  const view = renderer(gpu, { signal: end.signal, backend: cable })
  return { gpu, view, end }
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
}
