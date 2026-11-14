/** cable's batches on a test page: draws counted, pixels read back. */
import {
  addQuad,
  batch,
  cable,
  clear,
  flush,
  texture,
  type Cable,
  type ScaleMode,
  type Texture,
} from './index'

/** The scenario before's context: ended when the next starts (browsers keep only so many). */
let previous = new AbortController()

function start(width = 8, height = 8) {
  previous.abort()
  previous = new AbortController()
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  return cable(canvas, { signal: previous.signal })
}

/** Counts drawElements calls on this context. */
function counted(gpu: Cable): { calls: number } {
  const count = { calls: 0 }
  const original = gpu.gl.drawElements.bind(gpu.gl)
  gpu.gl.drawElements = (...args) => (count.calls++, original(...args))
  return count
}

function solid(gpu: Cable, rgba: number[]): Texture {
  return texture(gpu, new ImageData(new Uint8ClampedArray(rgba), 1, 1))
}

function pixel(
  gl: WebGL2RenderingContext,
  x: number,
  yFromTop: number,
  height: number,
) {
  const out = new Uint8Array(4)
  gl.readPixels(x, height - 1 - yFromTop, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  return [...out]
}

/** A square [x, y, size] as four corners, top-left first. */
const square = (x: number, y: number, s: number) => [
  x,
  y,
  x + s,
  y,
  x + s,
  y + s,
  x,
  y + s,
]

const scenarios = {
  /** 1000 quads of one texture: one draw call, and the corner is where it was put (y down). */
  oneCall() {
    const gpu = start()
    const draws = counted(gpu)
    const sprites = batch(gpu, { capacity: 2000 })
    const red = solid(gpu, [255, 0, 0, 255])
    clear(gpu, [0, 0, 0, 1])
    for (let i = 0; i < 1000; i++)
      addQuad(sprites, red, { corners: square(0, 0, 2) })
    flush(sprites)
    return {
      calls: draws.calls,
      inside: pixel(gpu.gl, 1, 1, 8),
      outside: pixel(gpu.gl, 5, 5, 8),
    }
  },
  /** One more texture than there are units: the batch draws twice. */
  manyTextures() {
    const gpu = start()
    const draws = counted(gpu)
    const sprites = batch(gpu, { capacity: 100 })
    const units = Math.min(
      16,
      gpu.gl.getParameter(gpu.gl.MAX_TEXTURE_IMAGE_UNITS),
    )
    for (let i = 0; i <= units; i++)
      addQuad(sprites, solid(gpu, [i, 0, 0, 255]), { corners: square(0, 0, 1) })
    flush(sprites)
    return { calls: draws.calls, units }
  },
  /** A full batch draws by itself: 5 quads with room for 2 is three calls. */
  overflow() {
    const gpu = start()
    const draws = counted(gpu)
    const sprites = batch(gpu, { capacity: 2 })
    const red = solid(gpu, [255, 0, 0, 255])
    for (let i = 0; i < 5; i++)
      addQuad(sprites, red, { corners: square(i, 0, 1) })
    flush(sprites)
    return draws.calls
  },
  /** Each quad its own texture's colour, tint and part of the texture. */
  looks() {
    const gpu = start()
    const sprites = batch(gpu, { capacity: 10 })
    clear(gpu, [0, 0, 0, 1])
    const strip = texture(
      gpu,
      new ImageData(
        new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]),
        2,
        1,
      ),
      { scaleMode: 'nearest' },
    )
    addQuad(sprites, strip, { corners: square(0, 0, 4), uv: [0.5, 0, 1, 1] })
    addQuad(sprites, solid(gpu, [255, 255, 255, 255]), {
      corners: square(4, 4, 4),
      tint: [0, 1, 0, 1],
    })
    flush(sprites)
    return {
      blueHalf: pixel(gpu.gl, 1, 1, 8),
      tintedGreen: pixel(gpu.gl, 6, 6, 8),
    }
  },
  /** A batch with its own fragment shader, reading the texture through sampleTexture and a uniform given at flush. */
  ownFragment() {
    const gpu = start()
    const fragment = `uniform float u_level;
void main() { color = vec4(sampleTexture(v_uv).rgb * u_level, 1.0); }
`
    const shaded = batch(gpu, { capacity: 4, fragment })
    addQuad(shaded, solid(gpu, [255, 255, 255, 255]), {
      corners: square(0, 0, 8),
    })
    flush(shaded, { uniforms: { u_level: 0.5 } })
    return pixel(gpu.gl, 4, 4, 8)
  },
  /**
   * A row of four texels, black and white in turn, drawn `scale` times
   * as wide with `scaleMode`: the red of every pixel of the row.
   */
  stripe([scale, scaleMode]: [number, ScaleMode]) {
    const width = 4 * scale
    const gpu = start(Math.ceil(width), 2)
    const sprites = batch(gpu, { capacity: 1 })
    const [b, w] = [
      [0, 0, 0, 255],
      [255, 255, 255, 255],
    ]
    const data = new Uint8ClampedArray([...b, ...w, ...b, ...w])
    const stripe = texture(gpu, new ImageData(data, 4, 1), { scaleMode })
    clear(gpu, [0, 0, 0, 1])
    addQuad(sprites, stripe, {
      corners: [0, 0, width, 0, width, 2, 0, 2],
    })
    flush(sprites)
    return Array.from(
      { length: Math.ceil(width) },
      (_, x) => pixel(gpu.gl, x, 0, 2)[0],
    )
  },
  /** For the eye: 4 000 quads of four colours over a 400×300 canvas, one draw call. */
  picture() {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 400, height: 300 })
    document.body.append(canvas)
    const gpu = cable(canvas, { signal: new AbortController().signal })
    const draws = counted(gpu)
    const colours = [
      [230, 57, 70],
      [241, 250, 238],
      [168, 218, 220],
      [69, 123, 157],
    ]
    const textures = colours.map((c) => solid(gpu, [...c, 255]))
    const sprites = batch(gpu, { capacity: 4000 })
    clear(gpu, [0.11, 0.21, 0.34, 1])
    for (let i = 0; i < 4000; i++) {
      const s = 3 + ((i * 7) % 9)
      addQuad(sprites, textures[i % 4]!, {
        corners: square((i * 37) % 400, (i * 53) % 300, s),
      })
    }
    flush(sprites)
    return draws.calls
  },
}

;(window as any).batchTest = scenarios
