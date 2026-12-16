/** cable's batches on a test page: draws counted, pixels read back. */
import {
  addQuad,
  addSmooth,
  addTriangles,
  batch,
  cable,
  clear,
  flush,
  framebuffer,
  readPixels,
  recordSmooth,
  recording,
  replay,
  rerecord,
  seal,
  smoothBatch,
  texture,
  type Cable,
  type Recorded,
  type ScaleMode,
  type SmoothShape,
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
const square = (
  x: number,
  y: number,
  s: number,
): [number, number, number, number, number, number, number, number] => [
  x,
  y,
  x + s,
  y,
  x + s,
  y + s,
  x,
  y + s,
]

/** Two texels, red then blue, read between them: a gradient's strip at its smallest. */
function redToBlue(gpu: Cable): Texture {
  const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255])
  return texture(gpu, new ImageData(data, 2, 1))
}

/** The red and blue `redToBlue` gives at u, 0 to 1: red up to its texel's centre, blue past the other's, mixed between. */
function stripAt(u: number): [number, number] {
  const blue = Math.min(1, Math.max(0, 2 * u - 0.5))
  return [255 * (1 - blue), 255 * blue]
}

/**
 * Canvas 2D's radial gradient at point p, from the circle (x0, y0, r0)
 * to (x1, y1, r1), in doubles: the largest ω whose circle, centre
 * c0 + ω·(c1 − c0) and radius r0 + ω·(r1 − r0) above 0, passes through
 * p; `null` for none, where it paints nothing.
 */
function canvasT(
  [px, py]: [number, number],
  [x0, y0, r0, x1, y1, r1]: [number, number, number, number, number, number],
): number | null {
  // |p − c(ω)|² = r(ω)²: a·ω² − 2b·ω + c = 0
  const [cx, cy, dr] = [x1 - x0, y1 - y0, r1 - r0]
  const [qx, qy] = [px - x0, py - y0]
  const a = cx * cx + cy * cy - dr * dr
  const b = qx * cx + qy * cy + r0 * dr
  const c = qx * qx + qy * qy - r0 * r0
  const roots =
    a === 0
      ? [c / (2 * b)]
      : b * b - a * c < 0
        ? []
        : [1, -1]
            .map((sign) => (b + sign * Math.sqrt(b * b - a * c)) / a)
            .sort((m, n) => n - m)
  return roots.find((w) => Number.isFinite(w) && r0 + w * dr > 0) ?? null
}

/** What `run` throws, or 'nothing'. */
function thrown(run: () => void): string {
  try {
    run()
    return 'nothing'
  } catch (error) {
    return (error as Error).message
  }
}

/** Resolves a task after `gpu`'s surface fires `type`: a restore is allowed only once the loss's event is over. */
const fired = (gpu: Cable, type: string) =>
  new Promise((done) =>
    gpu.surface.addEventListener(type, () => setTimeout(done), { once: true }),
  )

/** A batch's own fragment that reads no texture: the tint alone. */
const TINT_ONLY = 'void main() { color = v_tint; }\n'

/** A smooth fill of one triangle, (0, 0), (8, 0), (0, 8): white, no texture. */
function smoothTriangle(): SmoothShape {
  const FILL = 16 // Pixi's joint number for a fill's vertex
  const corner = (x: number, y: number) => [0, 0, x, y, x, y, 0, 0, FILL]
  return {
    vertices: [...corner(0, 0), ...corner(8, 0), ...corner(0, 8)],
    travel: [0, 0, 0],
    indices: [0, 1, 2],
    dash: null,
    width: 0,
    pixelLine: false,
    miterLimit: 10,
    tint: [1, 1, 1, 1],
    texture: null,
    uv: [1, 0, 0, 1, 0, 0],
  }
}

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
    addQuad(sprites, strip, {
      corners: square(0, 0, 4),
      uv: [0.5, 0, 1, 0, 1, 1, 0.5, 1],
    })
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
  /**
   * A 2 × 2 picture, red and green over blue and white, on a quad whose
   * corners each read their own point of it: the top-left the picture's
   * top-right, and on round, a quarter turn. The middle of each quarter
   * of the canvas: top-left, top-right, bottom-left, bottom-right.
   */
  cornersRead() {
    const gpu = start()
    const sprites = batch(gpu, { capacity: 1 })
    const four = new Uint8ClampedArray([
      ...[255, 0, 0, 255, 0, 255, 0, 255],
      ...[0, 0, 255, 255, 255, 255, 255, 255],
    ])
    const picture = texture(gpu, new ImageData(four, 2, 2), {
      scaleMode: 'nearest',
    })
    clear(gpu, [0, 0, 0, 1])
    addQuad(sprites, picture, {
      corners: square(0, 0, 8),
      uv: [1, 0, 1, 1, 0, 1, 0, 0],
    })
    flush(sprites)
    return [
      pixel(gpu.gl, 2, 2, 8),
      pixel(gpu.gl, 6, 2, 8),
      pixel(gpu.gl, 2, 6, 8),
      pixel(gpu.gl, 6, 6, 8),
    ]
  },
  /** A batch with its own fragment shader, reading the texture through sampleTexture and a uniform given in its draw options. */
  ownFragment() {
    const gpu = start()
    const fragment = `uniform float u_level;
void main() { color = vec4(sampleTexture(v_uv).rgb * u_level, 1.0); }
`
    const shaded = batch(gpu, { capacity: 4, fragment })
    addQuad(shaded, solid(gpu, [255, 255, 255, 255]), {
      corners: square(0, 0, 8),
    })
    shaded.draw = { uniforms: { u_level: 0.5 } }
    flush(shaded)
    return pixel(gpu.gl, 4, 4, 8)
  },
  /** A batch whose own fragment reads no texture, only the tint: what its flush says, and the pixel it draws. */
  texturelessFragment() {
    const gpu = start()
    const tinted = batch(gpu, { capacity: 4, fragment: TINT_ONLY })
    clear(gpu, [0, 0, 0, 1])
    addTriangles(tinted, null, {
      positions: [0, 0, 8, 0, 0, 8],
      tint: [1, 0, 0, 1],
    })
    return { said: thrown(() => flush(tinted)), drawn: pixel(gpu.gl, 1, 1, 8) }
  },
  /**
   * Seventeen textures, one more than the units, added to a batch told to
   * draw into a framebuffer, added to what is there, through a stencil
   * mask over its top row: the batch draws its first sixteen by itself at
   * the seventeenth, and they go where the seventeenth goes. The colours
   * of the framebuffer's two rows and of the canvas, which nothing is
   * drawn into.
   */
  drawnWhereTold() {
    const gpu = start(17, 2)
    const target = framebuffer(
      gpu,
      { width: 17, height: 2 },
      { topRowFirst: true },
    )
    clear(gpu, [0.2, 0.2, 0.2, 1])
    clear(gpu, [0, 0.2, 0, 1], { target })
    const sprites = batch(gpu, { capacity: 100 })
    {
      // the mask: the top row's level raised to 1
      sprites.draw = { target, stencil: { mode: 'increment', level: 0 } }
      const topRow = [0, 0, 17, 0, 17, 1, 0, 1] as const
      addQuad(sprites, solid(gpu, [255, 255, 255, 255]), { corners: topRow })
      flush(sprites)
    }
    sprites.draw = {
      target,
      blend: 'add',
      stencil: { mode: 'test', level: 1 },
    }
    for (let x = 0; x < 17; x++)
      addQuad(sprites, solid(gpu, [0, 0, 255, 255]), {
        corners: [x, 0, x + 1, 0, x + 1, 2, x, 2],
      })
    flush(sprites)
    const colours = (pixels: Uint8Array) => [
      ...new Set(
        Array.from({ length: pixels.length / 4 }, (_, i) =>
          pixels.slice(i * 4, i * 4 + 4).join(' '),
        ),
      ),
    ]
    const row = (y: number) =>
      colours(
        readPixels(gpu, { target, rect: { x: 0, y, width: 17, height: 1 } }),
      )
    return { top: row(0), bottom: row(1), canvas: colours(readPixels(gpu)) }
  },
  /** A batch's capacity of 0, of 1.5, and a smooth batch's of 0: what each says. */
  capacityMistakes() {
    const gpu = start()
    return {
      zero: thrown(() => batch(gpu, { capacity: 0 })),
      fraction: thrown(() => batch(gpu, { capacity: 1.5 })),
      smoothZero: thrown(() => smoothBatch(gpu, { capacity: 0 })),
    }
  },
  /** Triangles given fewer uvs than points: what addTriangles says. */
  shortUvs() {
    const shapes = batch(start(), { capacity: 2 })
    return thrown(() =>
      addTriangles(shapes, null, {
        positions: [0, 0, 1, 0, 0, 1],
        uvs: [0, 0, 1, 0],
      }),
    )
  },
  /** A smooth shape of 3 vertices and 9 indices into a smooth batch with room for 4 and 6: what addSmooth says. */
  smoothIndicesMistake() {
    const smooth = smoothBatch(start(), { capacity: 1 })
    const shape = { ...smoothTriangle(), indices: [0, 1, 2, 0, 1, 2, 0, 1, 2] }
    return thrown(() => addSmooth(smooth, [shape]))
  },
  /**
   * A batch with a fragment in GLSL ES 1.00 made while the context is
   * lost, where nothing compiles; then, once it is back, a quad added and
   * flushed twice: what each flush says.
   */
  async brokenFragmentAfterLoss() {
    const gpu = start()
    const lose = gpu.gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await fired(gpu, 'webglcontextlost')
    const old = batch(gpu, {
      capacity: 4,
      fragment: 'void main() { gl_FragColor = sampleTexture(v_uv); }\n',
    })
    lose.restoreContext()
    await fired(gpu, 'webglcontextrestored')
    const red = solid(gpu, [255, 0, 0, 255])
    return [0, 1].map(() => {
      addQuad(old, red, { corners: square(0, 0, 8) })
      return thrown(() => flush(old))
    })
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
    const moved = (points: readonly number[]) =>
      points.flatMap((_, i) => (i % 2 ? [] : at(points[i]!, points[i + 1]!)))
    const quad = {
      corners: square(1, 1, 10),
      uv: [0, 0, 1, 0, 1, 1, 0, 1] as const,
    }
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
    const [x0, y0, x1, y1, x2, y2, x3, y3] = moved(quad.corners)
    const corners = [x0!, y0!, x1!, y1!, x2!, y2!, x3!, y3!] as const
    addQuad(sprites, strip, { ...quad, corners, tint })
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
  /**
   * One recording sealed, rerecorded with other triangles three times:
   * fewer than at first, more, then a few more again. After each seal,
   * how many bufferData and bufferSubData calls it made, whether its
   * vertex array and buffers are still the ones it was made with, and
   * pixels where each shape is (y from the top).
   */
  rerecorded() {
    const gpu = start()
    const { gl } = gpu
    const calls = { bufferData: 0, bufferSubData: 0 }
    {
      // each upload counted, then passed on
      const data = gl.bufferData.bind(gl) as (...args: unknown[]) => void
      const sub = gl.bufferSubData.bind(gl) as (...args: unknown[]) => void
      gl.bufferData = ((...args: unknown[]) => (
        calls.bufferData++,
        data(...args)
      )) as typeof gl.bufferData
      gl.bufferSubData = ((...args: unknown[]) => (
        calls.bufferSubData++,
        sub(...args)
      )) as typeof gl.bufferSubData
    }
    const sealed = (kept: typeof shape) => {
      Object.assign(calls, { bufferData: 0, bufferSubData: 0 })
      seal(kept)
      return { ...calls }
    }
    const red = [1, 0, 0, 1] as const
    const blue = [0, 0, 1, 1] as const
    const green = [0, 1, 0, 1] as const
    const topLeft = [0, 0, 4, 0, 0, 4, 4, 0, 4, 4, 0, 4] // two triangles: the square 0 to 4
    const bottomRight = [8, 8, 8, 2, 2, 8]
    const shape = recording(gpu)
    addTriangles(shape, null, { positions: topLeft, tint: red })
    const first = sealed(shape)
    const made = [shape.vertexArray, shape.vertexBuffer, shape.indexBuffer]
    // fewer: three points where there were six
    rerecord(shape)
    addTriangles(shape, null, { positions: bottomRight, tint: blue })
    const fewer = sealed(shape)
    clear(gpu, [0, 0, 0, 1])
    replay(gpu, shape)
    const afterFewer = { old: pixel(gl, 1, 1, 8), now: pixel(gl, 6, 6, 8) }
    // more: nine points
    rerecord(shape)
    addTriangles(shape, null, {
      positions: [...topLeft, ...bottomRight],
      tint: green,
    })
    const more = sealed(shape)
    clear(gpu, [0, 0, 0, 1])
    replay(gpu, shape)
    const afterMore = [pixel(gl, 1, 1, 8), pixel(gl, 6, 6, 8)]
    // a few more again: twelve points, more than the nine the last growth made room for
    rerecord(shape)
    addTriangles(shape, null, {
      positions: [...topLeft, ...bottomRight, 8, 0, 8, 1, 7, 0],
      tint: red,
    })
    const fewMore = sealed(shape)
    const kept = [shape.vertexArray, shape.vertexBuffer, shape.indexBuffer]
    return {
      first,
      fewer,
      more,
      fewMore,
      sameObjects: kept.every((object, i) => object === made[i]),
      afterFewer,
      afterMore,
    }
  },
  /**
   * A recording sealed with nothing in it, rerecorded, then two squares
   * added one at a time: its room on the CPU, made again at none, grows
   * to hold them. Pixels in each square and beside them (y from the top).
   */
  rerecordedFromEmpty() {
    const gpu = start()
    const shape = recording(gpu)
    seal(shape)
    rerecord(shape)
    const blue = [0, 0, 1, 1] as const
    const topLeft = [0, 0, 4, 0, 0, 4, 4, 0, 4, 4, 0, 4]
    addTriangles(shape, null, { positions: topLeft, tint: blue })
    const bottomRight = topLeft.map((at) => at + 4)
    addTriangles(shape, null, { positions: bottomRight, tint: blue })
    seal(shape)
    clear(gpu, [0, 0, 0, 1])
    replay(gpu, shape)
    return [
      pixel(gpu.gl, 1, 1, 8),
      pixel(gpu.gl, 6, 6, 8),
      pixel(gpu.gl, 6, 1, 8),
    ]
  },
  /** Adding to a sealed recording, sealing it twice, replaying one not sealed, and rerecording one not sealed or freed throw, each saying so. */
  recordedMistakes() {
    const gpu = start()
    const red = solid(gpu, [255, 0, 0, 255])
    const open = recording(gpu)
    const notSealed = thrown(() => replay(gpu, open))
    const done = recording(gpu)
    seal(done)
    const own = new AbortController()
    const freed = recording(gpu, { signal: own.signal })
    seal(freed)
    own.abort()
    return {
      notSealed,
      added: thrown(() => addQuad(done, red, { corners: square(0, 0, 1) })),
      twice: thrown(() => seal(done)),
      rerecordOpen: thrown(() => rerecord(open)),
      rerecordFreed: thrown(() => rerecord(freed)),
      replayFreed: thrown(() => replay(gpu, freed)),
    }
  },
  /**
   * A texture freed by its own signal while a batch and a sealed
   * recording still draw it: the flush and the replay throw, saying so.
   */
  drawnFreed() {
    const gpu = start()
    const own = new AbortController()
    const blue = new ImageData(new Uint8ClampedArray([0, 0, 255, 255]), 1, 1)
    const freed = texture(gpu, blue, { signal: own.signal })
    const sprites = batch(gpu, { capacity: 4 })
    addQuad(sprites, freed, { corners: square(0, 0, 1) })
    const kept = recording(gpu)
    addQuad(kept, freed, { corners: square(0, 0, 1) })
    seal(kept)
    own.abort()
    const said = {
      flush: thrown(() => flush(sprites)),
      replay: thrown(() => replay(gpu, kept)),
    }
    clear(gpu, [0, 0, 0, 1])
    addQuad(sprites, solid(gpu, [0, 255, 0, 255]), { corners: square(0, 0, 8) })
    return {
      ...said,
      again: thrown(() => flush(sprites)),
      drawn: pixel(gpu.gl, 1, 1, 8),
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
   * throws nothing; once the context is back replaying or rerecording it
   * throws, saying to record another, and a new one draws.
   */
  async recordedLost() {
    const gpu = start()
    const shape = { positions: [0, 0, 8, 0, 0, 8], tint: [1, 0, 0, 1] as const }
    const before = recording(gpu)
    addTriangles(before, null, shape)
    seal(before)
    const smooth = recordSmooth(gpu, [smoothTriangle()])
    const lose = gpu.gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await fired(gpu, 'webglcontextlost')
    const whileLost = thrown(() => replay(gpu, before))
    lose.restoreContext()
    await fired(gpu, 'webglcontextrestored')
    const after = thrown(() => replay(gpu, before))
    const rerecorded = thrown(() => rerecord(before))
    const smoothAfter = thrown(() => replay(gpu, smooth))
    clear(gpu, [0, 0, 0, 1])
    const again = recording(gpu)
    addTriangles(again, null, shape)
    seal(again)
    replay(gpu, again)
    return {
      whileLost,
      after,
      rerecorded,
      smoothAfter,
      drawn: pixel(gpu.gl, 1, 1, 8),
    }
  },
  /**
   * A row of 16 pixels over a 2-texel strip, red to blue, read as a
   * linear gradient from t = −1 to t = 2 with `spread`: each pixel's red
   * and blue, and what the strip gives at the t it should read.
   */
  linearGradient(spread: 'clamp' | 'repeat' | 'mirror') {
    const gpu = start(16, 1)
    const shapes = batch(gpu, { capacity: 2 })
    clear(gpu, [0, 1, 0, 1])
    addTriangles(shapes, redToBlue(gpu), {
      positions: [0, 0, 16, 0, 16, 1, 0, 0, 16, 1, 0, 1],
      uvs: [-1, 0, 2, 0, 2, 0, -1, 0, 2, 0, -1, 0],
      gradient: { kind: 'linear', spread },
    })
    flush(shapes)
    const drawn = [...readPixels(gpu)]
    return Array.from({ length: 16 }, (_, x) => {
      const t = -1 + (3 * (x + 0.5)) / 16
      const read =
        spread === 'clamp'
          ? Math.min(1, Math.max(0, t))
          : spread === 'repeat'
            ? t - Math.floor(t)
            : 1 - Math.abs((((t % 2) + 2) % 2) - 1)
      return {
        drawn: [drawn[x * 4]!, drawn[x * 4 + 2]!],
        expected: stripAt(read),
      }
    })
  },
  /**
   * A 32 × 32 canvas under a radial gradient over the red-to-blue strip,
   * from the circle (x0, y0, r0) to (x1, y1, r1) in pixels, over green:
   * each pixel's red, green and blue, and what Canvas 2D's definition
   * gives there, worked out here in doubles (green where it paints nothing).
   */
  radialGradient(circles: [number, number, number, number, number, number]) {
    const [x0, y0, r0, x1, y1, r1] = circles
    const gpu = start(32, 32)
    const shapes = batch(gpu, { capacity: 2 })
    clear(gpu, [0, 1, 0, 1])
    // the space where the start centre is (0, 0) and the end's (1, 0), or one centre, as addTriangles reads it
    const apart = Math.hypot(x1 - x0, y1 - y0)
    const scale = 1 / (apart || Math.max(r0, r1))
    const [cos, sin] = apart ? [(x1 - x0) / apart, (y1 - y0) / apart] : [1, 0]
    const space = (x: number, y: number) => [
      ((x - x0) * cos + (y - y0) * sin) * scale,
      (-(x - x0) * sin + (y - y0) * cos) * scale,
    ]
    const corners = [0, 0, 32, 0, 32, 32, 0, 0, 32, 32, 0, 32]
    addTriangles(shapes, redToBlue(gpu), {
      positions: corners,
      uvs: corners.flatMap((_, i) =>
        i % 2 ? [] : space(corners[i]!, corners[i + 1]!),
      ),
      gradient: {
        kind: apart ? 'radial' : 'concentric',
        spread: 'clamp',
        r0: r0 * scale,
        dr: (r1 - r0) * scale,
      },
    })
    flush(shapes)
    const drawn = [...readPixels(gpu)]
    const pixels = []
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const at = (y * 32 + x) * 4
        const t = canvasT([x + 0.5, y + 0.5], circles)
        pixels.push({
          drawn: [drawn[at]!, drawn[at + 1]!, drawn[at + 2]!],
          expected:
            t === null
              ? [0, 255, 0]
              : [
                  stripAt(Math.min(1, Math.max(0, t)))[0]!,
                  0,
                  stripAt(Math.min(1, Math.max(0, t)))[1]!,
                ],
        })
      }
    return pixels
  },
  /**
   * A texture read as a picture and as a gradient takes two units; two
   * radial gradients whose radii differ past what the GPU's floats hold
   * share one; another spread takes another.
   */
  gradientUnits() {
    const gpu = start()
    const shapes = batch(gpu, { capacity: 10 })
    const strip = redToBlue(gpu)
    const triangle = { positions: [0, 0, 1, 0, 0, 1] }
    const radial = (r0: number, spread: 'clamp' | 'mirror') => ({
      ...triangle,
      gradient: { kind: 'radial', spread, r0, dr: 0.5 } as const,
    })
    addTriangles(shapes, strip, triangle)
    addTriangles(shapes, strip, radial(0.1, 'clamp'))
    addTriangles(shapes, strip, radial(0.1 + 1e-12, 'clamp'))
    addTriangles(shapes, strip, radial(0.1, 'mirror'))
    return shapes.textures.length
  },
  /** A radial gradient recorded and replayed draws what it draws batched: each draw call keeps how its units are read. */
  recordedGradient() {
    const gpu = start(16, 16)
    const strip = redToBlue(gpu)
    const shape = {
      positions: [0, 0, 16, 0, 16, 16, 0, 0, 16, 16, 0, 16],
      uvs: [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1],
      gradient: { kind: 'concentric', spread: 'repeat', r0: 0, dr: 0.5 },
    } as const
    clear(gpu, [0, 1, 0, 1])
    const shapes = batch(gpu, { capacity: 4 })
    addTriangles(shapes, strip, shape)
    flush(shapes)
    const batched = [...readPixels(gpu)]
    clear(gpu, [0, 1, 0, 1])
    const kept = recording(gpu)
    addTriangles(kept, strip, shape)
    seal(kept)
    replay(gpu, kept)
    const replayed = [...readPixels(gpu)]
    return {
      differ: batched.filter((byte, i) => byte !== replayed[i]).length,
      colours: new Set(batched.filter((_, i) => i % 4 === 2)).size,
    }
  },
  /** A radial gradient whose r0 is below 0, or not a number, throws, saying so. */
  gradientMistake() {
    const gpu = start()
    const shapes = batch(gpu, { capacity: 2 })
    try {
      addTriangles(shapes, null, {
        positions: [0, 0, 1, 0, 0, 1],
        gradient: { kind: 'radial', spread: 'clamp', r0: -1, dr: 1 },
      })
      return 'nothing'
    } catch (error) {
      return (error as Error).message
    }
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
