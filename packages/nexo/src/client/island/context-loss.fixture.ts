/**
 * A scene drawn, its context lost and given back, drawn again: what
 * cable kept and what island remakes itself come back the same.
 */
import * as cable from '../cable/index'
import { clear, readPixels, texture } from '../cable/index'
import { blur, filter } from '../glass/index'
import { add } from '../line/index'
import {
  addParticle,
  draw,
  fill,
  generateTexture,
  graphics,
  group,
  linearGradient,
  particles,
  rect,
  renderer,
  smoothGraphics,
  sprite,
  text,
} from './index'

const life = { signal: new AbortController().signal }

const solid = (gpu: cable.Cable, rgba: number[]) =>
  texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))

/** Each colour to its opposite, alpha kept. */
const invert = filter({
  fragment: `in vec2 vTextureCoord;
uniform sampler2D uTexture;
out vec4 finalColor;
void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(c.a - c.rgb, c.a);
}`,
})

/** Resolves a task after `canvas` fires `type`: a restore is allowed only once the loss's event is over. */
const fired = (canvas: HTMLCanvasElement, type: string) =>
  new Promise((done) =>
    canvas.addEventListener(type, () => setTimeout(done), { once: true }),
  )

;(window as any).contextLossTest = {
  /**
   * A page that loses its context while it loads: a blurred square drawn
   * into a texture while the context is gone, again in onContextRestored
   * (as a page remakes what only the GPU held), and a sprite of it as
   * the soft mask of white. The middle of the white, once it is back.
   */
  /**
   * A graphics kept on the GPU and a smooth graphics, each recorded for
   * the first time while the context is gone (their shared programs made
   * then, with nothing to ask the GPU), drawn again once it is back: the
   * middle of each, red and green.
   */
  async firstRecordedWhileLost() {
    const canvas = Object.assign(document.createElement('canvas'), {
      width: 40,
      height: 20,
    })
    const gpu = cable.cable(canvas, life)
    const view = renderer(gpu, { ...life, backend: cable })
    const kept = graphics({ batchMode: 'no-batch' })
    rect(kept, 0, 0, 20, 20)
    fill(kept, [1, 0, 0, 1])
    const smooth = smoothGraphics({ x: 20, batchMode: 'no-batch' })
    rect(smooth, 0, 0, 20, 20)
    fill(smooth, [0, 1, 0, 1])
    const root = group()
    add(root, kept, life)
    add(root, smooth, life)
    const lose = gpu.gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await fired(canvas, 'webglcontextlost')
    draw(view, root) // recorded while gone: nothing to draw into
    lose.restoreContext()
    await fired(canvas, 'webglcontextrestored')
    clear(gpu, [0, 0, 0, 1])
    draw(view, root)
    const pixels = readPixels(gpu)
    const at = (x: number) => [
      ...pixels.subarray((10 * 40 + x) * 4, (10 * 40 + x) * 4 + 4),
    ]
    return { kept: at(10), smooth: at(30) }
  },

  async generatedWhileLost() {
    const canvas = Object.assign(document.createElement('canvas'), {
      width: 64,
      height: 64,
    })
    const square = graphics({ filters: [blur({ strength: 4 })] })
    rect(square, 16, 16, 32, 32)
    fill(square, [1, 1, 1, 1])
    const frame = { x: 0, y: 0, width: 64, height: 64 }
    const focus = sprite({ width: 1, height: 1 }) // its texture is the spotlight, made below
    const gpu = cable.cable(canvas, {
      ...life,
      onContextRestored: () => (focus.texture = spotlight()),
    })
    const view = renderer(gpu, { ...life, backend: cable })
    const spotlight = () =>
      generateTexture(view, square, { ...life, frame }).texture
    const lose = gpu.gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await fired(canvas, 'webglcontextlost')
    focus.texture = spotlight() // made while lost: its shaders compile only once the context is back
    lose.restoreContext()
    await fired(canvas, 'webglcontextrestored')
    const white = sprite(solid(gpu, [255, 255, 255, 255]), {
      width: 64,
      height: 64,
      mask: { node: focus, soft: true },
    })
    clear(gpu, [0, 0, 0, 1])
    draw(view, white)
    return [...readPixels(gpu, { rect: { x: 32, y: 32, width: 1, height: 1 } })]
  },
  /** Sprites, text, a filter, a cached group, a gradient, a graphics kept on the GPU, a render group and particles, before and after; a generated texture after. */
  async scene() {
    const calls = { lost: 0, restored: 0 }
    const canvas = Object.assign(document.createElement('canvas'), {
      width: 64,
      height: 64,
    })
    const gpu = cable.cable(canvas, {
      ...life,
      onContextLost: () => calls.lost++,
      onContextRestored: () => calls.restored++,
    })
    const view = renderer(gpu, { ...life, backend: cable })
    const stage = group()
    {
      // one of each: what cable keeps, and what island makes of its own
      const red = solid(gpu, [255, 0, 0, 255])
      add(stage, sprite(red, { width: 16, height: 16 }), life)
      add(stage, text('A', { x: 20, fontSize: 16, fill: 'white' }), life)
      const inverted = group({ x: 40, filters: [invert] })
      add(
        inverted,
        sprite(solid(gpu, [0, 0, 255, 255]), { width: 16, height: 16 }),
        life,
      )
      add(stage, inverted, life)
      const cached = group({ y: 24, cacheAsTexture: {} })
      add(
        cached,
        sprite(solid(gpu, [0, 255, 0, 255]), { width: 16, height: 8 }),
        life,
      )
      add(cached, sprite(red, { y: 8, width: 16, height: 8 }), life)
      add(stage, cached, life)
      const shade = graphics({ x: 20, y: 24 })
      rect(shade, 0, 0, 24, 16)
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
      const kept = graphics({ x: 46, y: 46, batchMode: 'no-batch' }) // on the GPU, recorded again once the context is back
      rect(kept, 0, 0, 12, 12)
      fill(kept, 'orange')
      add(stage, kept, life)
      const fleet = group({ x: 24, y: 56, renderGroup: true }) // recorded on the GPU too, recorded again once the context is back
      add(
        fleet,
        sprite(solid(gpu, [255, 255, 0, 255]), { width: 6, height: 6 }),
        life,
      )
      add(fleet, sprite(red, { x: 8, width: 6, height: 6 }), life)
      add(stage, fleet, life)
      const sparks = particles(red, { capacity: 2, y: 48 })
      addParticle(sparks, { x: 0, y: 0, scaleX: 8, scaleY: 8 })
      addParticle(sparks, { x: 12, y: 4, scaleX: 8, scaleY: 8 })
      add(stage, sparks, life)
    }
    const shown = () => {
      clear(gpu, [0, 0, 0, 1])
      draw(view, stage)
      return [...readPixels(gpu)]
    }
    const before = shown()
    const generated = generateTexture(view, stage, { ...life, resolution: 1 })
    const generatedBefore = [...readPixels(gpu, { target: generated })]
    const lose = gpu.gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await fired(canvas, 'webglcontextlost')
    console.info('lost: start')
    let whileLost = 'no error'
    try {
      for (let frame = 0; frame < 10; frame++) shown()
    } catch (error) {
      whileLost = (error as Error).message
    }
    console.info('lost: end')
    lose.restoreContext()
    await fired(canvas, 'webglcontextrestored')
    const after = shown()
    const differ = before.filter((byte, i) => byte !== after[i]).length
    const painted = new Set(before.join().match(/\d+,\d+,\d+,\d+/g)).size // a scene of many colours, not a blank one
    return {
      differ,
      painted,
      whileLost,
      calls,
      generatedBefore: generatedBefore.some((byte) => byte > 0),
      generatedAfter: [...readPixels(gpu, { target: generated })].some(
        (byte) => byte > 0,
      ),
    }
  },
}
