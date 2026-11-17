/** cable's batches on a test page: draws counted, pixels read back. */
import {
  addQuad,
  addTriangles,
  batch,
  cable,
  clear,
  flush,
  readPixels,
  recording,
  replay,
  seal,
  texture,
  type Cable,
  type Recorded,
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
  /**
   * The same quads and triangles batched where they land, and recorded
   * where they start then replayed under a matrix (a turn, a scale, a
   * move) and a tint: the same pixels, on a 32 × 32 canvas, read whole.
   */
  recordedAsBatched() {
    const gpu = start(32, 32)
    const strip = texture(
      gpu,
      new ImageData(
        new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]),
        2,
        1,
      ),
    )
    const matrix = [0, 1.5, -1.5, 0, 30, 2] as const // a quarter turn, half again as large, moved
    const tint = [0.5, 0.25, 0.5, 0.5] as const
    const at = (x: number, y: number) => [
      matrix[0] * x + matrix[2] * y + matrix[4],
      matrix[1] * x + matrix[3] * y + matrix[5],
    ]
    const moved = (points: number[]) =>
      points.flatMap((_, i) => (i % 2 ? [] : at(points[i]!, points[i + 1]!)))
    const quad = { corners: square(1, 1, 10), uv: [0, 0, 1, 1] }
    const shape = {
      positions: [12, 2, 18, 2, 12, 14],
      tint: [0, 0.5, 0, 0.5] as const,
    }
    const times = (a: readonly number[]) =>
      a.map((c, i) => c * tint[i]!) as unknown as [
        number,
        number,
        number,
        number,
      ]
    // batched, where they land
    clear(gpu, [0, 0, 0, 1])
    const sprites = batch(gpu, { capacity: 4 })
    addQuad(sprites, strip, { ...quad, corners: moved(quad.corners), tint })
    addTriangles(sprites, null, {
      positions: moved(shape.positions),
      tint: times(shape.tint),
    })
    flush(sprites)
    const batched = [...readPixels(gpu)]
    // recorded where they start, replayed
    clear(gpu, [0, 0, 0, 1])
    const kept = recording(gpu)
    addQuad(kept, strip, quad)
    addTriangles(kept, null, shape)
    seal(kept)
    replay(gpu, kept, { matrix, tint })
    const replayed = [...readPixels(gpu)]
    return {
      differ: batched.filter((byte, i) => byte !== replayed[i]).length,
      painted: batched.filter((byte, i) => i % 4 === 0 && byte > 0).length,
    }
  },
  /**
   * A recording's draw calls: one for 16 textures, another for a 17th;
   * one for 16 384 quads, another past them. Each replay draws them all,
   * and draws again as often as asked.
   */
  recordedCalls() {
    const gpu = start()
    const draws = counted(gpu)
    const textures = recording(gpu)
    for (let i = 0; i <= 16; i++)
      addQuad(textures, solid(gpu, [i, 0, 0, 255]), {
        corners: square(0, 0, 1),
      })
    seal(textures)
    replay(gpu, textures)
    const byTextures = draws.calls
    const red = solid(gpu, [255, 0, 0, 255])
    const many = recording(gpu)
    for (let i = 0; i < 16_385; i++)
      addQuad(many, red, { corners: square(0, 0, 1) })
    seal(many)
    replay(gpu, many)
    replay(gpu, many)
    const calls = ({ draws }: Recorded) => draws.length
    return {
      byTextures,
      bySize: draws.calls - byTextures,
      recorded: [calls(textures.recorded), calls(many.recorded)],
    }
  },
  /** Adding to a sealed recording, sealing it twice and replaying one not sealed throw, each saying so. */
  recordedMistakes() {
    const gpu = start()
    const red = solid(gpu, [255, 0, 0, 255])
    const thrown = (run: () => void) => {
      try {
        run()
        return 'nothing'
      } catch (error) {
        return (error as Error).message
      }
    }
    const open = recording(gpu)
    const notSealed = thrown(() => replay(gpu, open))
    const done = recording(gpu)
    seal(done)
    return {
      notSealed,
      added: thrown(() => addQuad(done, red, { corners: square(0, 0, 1) })),
      twice: thrown(() => seal(done)),
    }
  },
  /**
   * Two gpus' recordings: those on one share its program and white
   * pixel, kept on that gpu, made on its first recording; the other's
   * are its own.
   */
  recordingParts() {
    const gpu = start()
    const other = cable(document.createElement('canvas'), {
      signal: previous.signal,
    })
    const before = gpu.kept.recordingParts
    const [first, second, elsewhere] = [
      recording(gpu),
      recording(gpu),
      recording(other),
    ]
    const parts = gpu.kept.recordingParts!
    return {
      before,
      onGpu: first.program === parts.program && first.white === parts.white,
      shared: second.program === parts.program && second.white === parts.white,
      apart:
        elsewhere.program !== parts.program &&
        elsewhere.white !== parts.white &&
        elsewhere.program === other.kept.recordingParts!.program,
    }
  },
  /** A recording replayed on a context other than the one it was recorded on throws, saying so. */
  recordedElsewhere() {
    const gpu = start()
    const canvas = document.createElement('canvas')
    const other = cable(canvas, { signal: previous.signal })
    const kept = recording(gpu)
    addTriangles(kept, null, { positions: [0, 0, 8, 0, 0, 8] })
    seal(kept)
    try {
      replay(other, kept)
      return 'nothing'
    } catch (error) {
      return (error as Error).message
    }
  },
  /**
   * A recording while the context is lost: replaying it draws nothing and
   * throws nothing; once the context is back it throws, saying to record
   * it again, and a new one draws.
   */
  async recordedLost() {
    const gpu = start()
    const fired = (type: string) =>
      new Promise((done) =>
        gpu.surface.addEventListener(type, () => setTimeout(done), {
          once: true,
        }),
      )
    const shape = { positions: [0, 0, 8, 0, 0, 8], tint: [1, 0, 0, 1] as const }
    const before = recording(gpu)
    addTriangles(before, null, shape)
    seal(before)
    const lose = gpu.gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await fired('webglcontextlost')
    let whileLost = 'nothing'
    try {
      replay(gpu, before)
    } catch (error) {
      whileLost = (error as Error).message
    }
    lose.restoreContext()
    await fired('webglcontextrestored')
    let after = 'nothing'
    try {
      replay(gpu, before)
    } catch (error) {
      after = (error as Error).message
    }
    clear(gpu, [0, 0, 0, 1])
    const again = recording(gpu)
    addTriangles(again, null, shape)
    seal(again)
    replay(gpu, again)
    return { whileLost, after, drawn: pixel(gpu.gl, 1, 1, 8) }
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
