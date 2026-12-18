import { current, keep, stale, type Cable } from './cable'
import type { Color } from './clear'
import { aim, rowsBottomUpOf, type Framebuffer } from './framebuffer'
import { program, type Program } from './program'
import { setUniformValues, type UniformValue } from './render'
import { SHARP_UV } from './sharp'
import type { SmoothBatch, SmoothRecording } from './smooth-recording'
import {
  resetState,
  useBlend,
  useStencil,
  type BlendMode,
  type Stencil,
} from './state'
import { texture, type Texture } from './texture'

/** Floats per vertex: x, y, u, v, the tint's r, g, b, a, and which texture. */
const FLOATS = 9
export const VERTICES_PER_QUAD = 4
export const INDICES_PER_QUAD = 6
/** Bytes in each number a buffer holds: a 32-bit float, or a 32-bit index. */
export const BYTES_PER_NUMBER = 4

/**
 * What a batch, a recording and their smooth kinds all hold: one shape
 * at runtime (see `batchFields`); `recorded` and `floats` tell them
 * apart, each kind its own type.
 */
export interface BatchFields {
  readonly gpu: Cable
  /** Room for this many quads: `capacity × 4` vertices and `capacity × 6` indices. */
  readonly capacity: number
  readonly program: Program
  /** These three are made again on the batch's first use after a lost context comes back. */
  vertexArray: WebGLVertexArrayObject
  vertexBuffer: WebGLBuffer
  indexBuffer: WebGLBuffer
  /** What was added since the last draw, `floats` numbers a vertex; a recording's grows. */
  vertexData: Float32Array
  indexData: Uint32Array
  /** The textures in this draw, each in its own unit, by its index in the shader. */
  readonly textures: Texture[]
  /**
   * How each unit's texture is read: as a picture (`null`), or as a
   * gradient's colours (see `addTriangles`). A texture read two ways
   * takes two units.
   */
  readonly gradients: (Gradient | null)[]
  readonly units: number
  /** A 1×1 white texture: what `addTriangles` draws with when given no texture. */
  readonly white: Texture
  /** How many vertices and indices were written since the last draw (a recording: since it was emptied). */
  vertexCount: number
  indexCount: number
  /** A recording's own state (`recording`); `null` in a batch. */
  readonly recorded: Recorded | null
  /** Numbers per vertex: 9 for quads and triangles, more for smooth shapes (`smoothBatch`), which only `addSmooth` writes. */
  readonly floats: number
}

/** Many textured quads and triangles, drawn in as few calls as their textures allow. */
export interface Batch extends BatchFields {
  readonly recorded: null
  readonly floats: typeof FLOATS
  /**
   * How its flushes draw: into what (`target`), mixed and masked how,
   * snapped to what grid, with what values for its own fragment's
   * uniforms. Every flush reads it, the one a full batch makes by itself
   * too, so set it before adding what goes there. `{}` at first: the
   * surface, plainly.
   *
   *   sprites.draw = { target: layer, blend: 'add' }
   */
  draw: FlushOptions
}

/** Any of the four: what the code they share (`roomFor`, `unitOf`) takes. */
export type BatchOrRecording = Batch | Recording | SmoothBatch | SmoothRecording

export interface BatchOptions {
  readonly capacity: number
  readonly signal?: AbortSignal
  /**
   * The batch's own fragment shader, for an effect (signed-distance text,
   * a filter). cable puts before it `#version 300 es`, the precision, the
   * inputs `v_uv`, `v_tint` and `flat int v_texture`, the output `color`,
   * and `vec4 sampleTexture(vec2 uv)`, which reads the quad's texture:
   * write your uniforms and `main`. The default is
   * `void main() { color = sampleTexture(v_uv) * v_tint; }`.
   */
  readonly fragment?: string
}

/**
 * Quads and triangles recorded once and kept on the GPU, to be drawn
 * again under a matrix and a tint (`replay`): a shape that doesn't
 * change is copied to the GPU once, not on every frame. Recorded with
 * the same `addQuad` and `addTriangles` as a batch, in the same vertex
 * layout; it grows instead of drawing when full, and starts another
 * draw call only for a 17th texture or past `RECORDED_QUADS` quads' room.
 * Its fields are a batch's: one shape for all four kinds (see `batchFields`).
 */
export interface Recording extends BatchFields {
  readonly recorded: Recorded
  readonly floats: typeof FLOATS
}

/** What a recording holds besides a batch's fields. */
export interface Recorded {
  /** Where the draw call being recorded starts: its first index and its first vertex. */
  start: { indices: number; vertices: number }
  /** The draw calls recorded, each its textures, how each is read, and its run of indices. */
  readonly draws: {
    textures: Texture[]
    gradients: (Gradient | null)[]
    first: number
    count: number
  }[]
  /** Copied to the GPU by `seal`: nothing more can be added until `rerecord`. */
  sealed: boolean
  /** How many bytes its vertex and index buffers hold on the GPU: what `seal` writes over in place when what it copies fits. */
  readonly bytes: { vertices: number; indices: number }
}

/**
 * One draw call's room in a recording, a smooth one's too: 16 384 quads,
 * 65 536 vertices, as a static batch in Unity holds (whose indices are
 * 16 bits). A recording's are 32 bits, so this isn't a limit of the
 * indices: it keeps each draw call as large as a big batch's, not one
 * call of every vertex a huge shape has.
 */
export const RECORDED_QUADS = 16_384

/**
 * An empty recording on `gpu`: `addQuad` and `addTriangles` write into it
 * as into a batch, `seal` copies it to the GPU, `replay` draws it, as
 * often as you like; `rerecord` empties it to record other triangles
 * into the same GL objects. Those are freed with the context, or with
 * `signal`. It keeps no copy: after a lost context comes back, `replay`
 * throws, and you make another.
 *
 *   const star = recording(gpu, { signal })
 *   addTriangles(star, null, { positions, tint })
 *   seal(star)
 *   replay(gpu, star, { matrix: [2, 0, 0, 2, x, y] }) // every frame
 */
export function recording(
  gpu: Cable,
  options: { readonly signal?: AbortSignal } = {},
): Recording {
  // one program and white pixel for all of this gpu's recordings, made on its first: freed with it, made again after a lost context as all cable keeps
  gpu.kept.recordingParts ??= {
    program: program(gpu, shaders(UNITS)),
    white: whitePixel(gpu),
  }
  const { program: shaderProgram, white } = gpu.kept.recordingParts
  current(gpu, shaderProgram) // made again first if the context came back since: made while it was gone, it knew none of its attributes
  const parts = buffers(gpu, shaderProgram, 0) // empty: `seal` fills them
  const recorded: Recorded = {
    start: { indices: 0, vertices: 0 },
    draws: [],
    sealed: false,
    bytes: { vertices: 0, indices: 0 },
  }
  const sizes = { capacity: RECORDED_QUADS, vertices: 1024, indices: 2048 } // to start with: they double as they fill
  const made = batchFields<Recording>(
    gpu,
    shaderProgram,
    white,
    parts,
    sizes,
    recorded,
    FLOATS,
  )
  keep(gpu, made, {
    remake: () => {
      throw staleRecording(made)
    },
    free: () => free(gpu.gl, made),
    signal: options.signal,
  })
  return made
}

/**
 * Copies what `recording` holds to the GPU (32-bit indices), and lets go
 * of it on the CPU. Adding to it after throws, until `rerecord`. What
 * fits in its buffers is written over them (`bufferSubData`), as Pixi
 * updates a buffer; only more than they hold makes them larger
 * (`bufferData`), to exactly its size.
 *
 *   seal(star)
 */
export function seal(recording: Recording | SmoothRecording): void {
  const { recorded, gpu } = recording
  if (recorded.sealed) throw sealedAlready()
  if (stale(gpu, recording)) throw staleRecording(recording) // its buffers went with a lost context
  cut(recording, recorded) // the last draw call
  {
    // into the buffers its vertex array reads: over what they hold when it fits, into larger ones when not
    const { gl } = gpu
    const { bytes } = recorded
    const uploads = [
      {
        target: gl.ARRAY_BUFFER,
        buffer: recording.vertexBuffer,
        data: recording.vertexData.subarray(
          0,
          recording.vertexCount * recording.floats,
        ),
        which: 'vertices',
      },
      {
        target: gl.ELEMENT_ARRAY_BUFFER,
        buffer: recording.indexBuffer,
        data: recording.indexData.subarray(0, recording.indexCount),
        which: 'indices',
      },
    ] as const
    gl.bindVertexArray(recording.vertexArray) // the index buffer is the vertex array's own
    for (const { target, buffer, data, which } of uploads) {
      gl.bindBuffer(target, buffer)
      if (data.byteLength > bytes[which]) {
        gl.bufferData(target, data.byteLength, gl.STATIC_DRAW)
        bytes[which] = data.byteLength
      }
      gl.bufferSubData(target, 0, data)
    }
    gl.bindVertexArray(null)
  }
  recorded.sealed = true
  recording.vertexData = new Float32Array(0) // no copy kept: other triangles are recorded anew (`rerecord`)
  recording.indexData = new Uint32Array(0)
}

const sealedAlready = () =>
  new Error(
    'cable: this recording is sealed; rerecord it, or record another one, for other triangles',
  )

/**
 * Empties a sealed recording to record other triangles into it, with
 * the same `addQuad` and `addTriangles`, then `seal`: its vertex array
 * and buffers are kept, so a shape that changes every frame makes no
 * new GL objects and declares no attributes again, and `seal` writes
 * over its buffers what fits in them. Its room on the CPU is made again
 * as large as what it held last, which a shape the same size fills
 * without growing. One not sealed, freed by its signal, or made before
 * the context was lost (its buffers went with it) throws.
 *
 *   rerecord(star) // the star changed
 *   addTriangles(star, null, { positions, tint })
 *   seal(star)
 */
export function rerecord(recording: Recording | SmoothRecording): void {
  const { recorded, gpu } = recording
  const { kind, maker } = madeBy(recording)
  if (!recorded.sealed)
    throw new Error(
      `cable: rerecord: this ${kind} isn't sealed; record into it as it is, or seal it first`,
    )
  if (!gpu.kept.remakes.has(recording))
    throw new Error(
      `cable: rerecord: this ${kind} was freed when its signal aborted; make another with ${maker}`,
    )
  if (stale(gpu, recording))
    throw new Error(
      `cable: rerecord: this ${kind} was made before the context was lost, and its buffers went with it; make another with ${maker}`,
    )
  recorded.sealed = false
  recorded.draws.length = 0
  recorded.start = { indices: 0, vertices: 0 }
  recording.vertexData = new Float32Array(
    recording.vertexCount * recording.floats,
  )
  recording.indexData = new Uint32Array(recording.indexCount)
  recording.vertexCount = 0
  recording.indexCount = 0
}

export const staleRecording = (recording: Recording | SmoothRecording) => {
  const { kind, maker } = madeBy(recording)
  return new Error(
    `cable: this ${kind} was made before the context was lost, and it keeps no copy to make again; make another with ${maker}`,
  )
}

/** What a recording is called in a message, and the call that makes another: a smooth one's vertices hold more numbers. */
function madeBy(recording: Recording | SmoothRecording) {
  return recording.floats === FLOATS
    ? { kind: 'recording', maker: 'recording()' }
    : { kind: 'smooth recording', maker: 'recordSmooth()' }
}

export interface ReplayOptions extends Omit<FlushOptions, 'uniforms'> {
  /**
   * `[a, b, c, d, tx, ty]`: a recorded point (x, y) is drawn at
   * (a·x + c·y + tx, b·x + d·y + ty), before the pixel grid snaps it.
   * No change by default.
   */
  readonly matrix?: readonly [number, number, number, number, number, number]
  /** Multiplies every vertex's tint, premultiplied as every colour: white by default. */
  readonly tint?: Color
  /**
   * A smooth recording made with `dashes` only (another throws): every
   * stroke drawn with these dashes instead of its own, as `addSmooth`'s
   * `dash`. Its own by default.
   */
  readonly dash?: StrokeDash
}

/**
 * Dashes `dash` long, `gap` apart, given to every stroke of smooth
 * shapes over their own, at the draw: in the shapes' own pixels, scaled
 * with them; a `pixelLine`'s in CSS pixels, `resolution` target
 * pixels each, as its width.
 */
export interface StrokeDash {
  readonly dash: number
  readonly gap: number
  readonly resolution: number
}

/**
 * Draws a sealed recording, into the surface or `target`, moved by
 * `matrix` and multiplied by `tint` on the GPU: nothing is copied. Its
 * draw calls are its own: draw what a batch holds before, so the order
 * holds. While the context is lost it draws nothing. `gpu` comes
 * first, as in cable's other draws (`clear`, `render`), and is the one
 * it was recorded on: another throws.
 *
 *   replay(gpu, star, { matrix: [1, 0, 0, 1, 40, 30], tint: [0.5, 0.5, 0.5, 0.5] })
 */
export function replay(
  gpu: Cable,
  recording: Recording | SmoothRecording,
  options: ReplayOptions = {},
): void {
  if (!recording.recorded.sealed)
    throw new Error("cable: replay: this recording isn't sealed; seal it first")
  if (recording.gpu !== gpu)
    throw new Error(
      "cable: replay: this recording was made on another gpu, whose buffers this one can't read; replay it there, or record it on this one",
    )
  if (stale(gpu, recording)) throw staleRecording(recording)
  current(gpu, recording) // one freed by its signal throws, saying so: its buffers are gone
  const { gl } = gpu
  if (gl.isContextLost()) return
  const shaderProgram = recording.program // its gpu's, shared by all its recordings
  aim(gpu, options.target)
  current(gpu, shaderProgram)
  gl.useProgram(shaderProgram.handle)
  targetUniforms(gl, gpu, shaderProgram, options)
  {
    // where its points go, and the tint over them
    const [a, b, c, d, tx, ty] = options.matrix ?? [1, 0, 0, 1, 0, 0]
    const matrix = shaderProgram.uniforms.get('u_matrix')!.location
    gl.uniformMatrix3fv(matrix, false, [a, b, 0, c, d, 0, tx, ty, 1])
    gl.uniform4fv(
      shaderProgram.uniforms.get('u_tint')!.location,
      options.tint ?? WHITE,
    )
  }
  const dashes = shaderProgram.uniforms.get('u_dash')?.location ?? null
  if (options.dash && !dashes)
    throw new Error(
      'cable: replay: dash is for a smooth recording made with { dashes: true }; this one has no dashes to give',
    )
  try {
    if (options.dash) {
      const { dash, gap, resolution } = checkedDash(options.dash, 'replay')
      gl.uniform4f(dashes, 1, dash, gap, resolution)
    }
    useBlend(gl, options.blend)
    useStencil(gl, options.stencil)
    gl.bindVertexArray(recording.vertexArray)
    for (const { textures, gradients, first, count } of recording.recorded
      .draws) {
      bindUnits(gl, gpu, shaderProgram, textures, gradients) // a texture freed while the recording held it throws
      const offset = first * BYTES_PER_NUMBER // in bytes into the indices
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, offset)
    }
  } finally {
    // the plain state back, whether a draw threw or not; the program is
    // shared with smooth batches, which read their dashes from their
    // vertices: off again
    gl.bindVertexArray(null)
    if (options.dash) gl.uniform4f(dashes, 0, 0, 0, 0)
    resetState(gl)
  }
}

/** `dash` checked: dash and gap of 0 or more, a resolution above 0. */
export function checkedDash(dash: StrokeDash, use: string): StrokeDash {
  const { dash: long, gap, resolution } = dash
  if (!(long >= 0 && gap >= 0 && Number.isFinite(long + gap)))
    throw new Error(
      `cable: ${use}: dash takes dash and gap of 0 or more, not ${long} and ${gap}`,
    )
  if (!(resolution > 0 && Number.isFinite(resolution)))
    throw new Error(
      `cable: ${use}: dash's resolution is above 0, not ${resolution}`,
    )
  return dash
}

/** Closes the draw call being recorded, if it holds anything; the next starts with no textures. */
export function cut(target: BatchOrRecording, recorded: Recorded): void {
  const { start, draws } = recorded
  const { indexCount, vertexCount, textures, gradients } = target
  if (indexCount > start.indices) {
    const count = indexCount - start.indices
    const first = start.indices
    draws.push({
      textures: [...textures],
      gradients: [...gradients],
      first,
      count,
    })
  }
  textures.length = 0
  gradients.length = 0
  recorded.start = { indices: indexCount, vertices: vertexCount }
}

/**
 * A batch's or a recording's fields, smooth or not, always in this
 * order: one shape for all four, so the code they share (`roomFor`,
 * `unitOf`) reads any as fast. Measured: with two shapes, a forest of
 * 1000 batched graphics drew in 2.7 ms instead of 2.3 once recordings
 * had been made. A recording's `draw` is never read (`replay` takes its
 * own options): it is there for the shape.
 */
export function batchFields<Made extends BatchOrRecording>(
  gpu: Cable,
  shaderProgram: Program,
  white: Texture,
  parts: ReturnType<typeof buffers>,
  sizes: { capacity: number; vertices: number; indices: number },
  recorded: Made['recorded'],
  floats: Made['floats'],
): Made {
  const made: BatchFields & { draw: FlushOptions } = {
    gpu,
    program: shaderProgram,
    units: UNITS,
    white,
    ...parts,
    capacity: sizes.capacity,
    vertexData: new Float32Array(sizes.vertices * floats),
    indexData: new Uint32Array(sizes.indices),
    textures: [],
    gradients: [],
    vertexCount: 0,
    indexCount: 0,
    draw: {},
    recorded,
    floats,
  }
  return made as Made // the kind its `recorded` and `floats` make it
}

/** `capacity` checked: a whole number of quads, 1 or more (0 would never make room, and would loop for ever). */
export function checkedCapacity(capacity: number, call: string): number {
  if (Number.isInteger(capacity) && capacity >= 1) return capacity
  throw new RangeError(
    `cable: ${call}: capacity is ${capacity}; it's how many quads it holds, a whole number of 1 or more`,
  )
}

/**
 * Room for `capacity` quads (or the triangles that fit in the same room),
 * made once: a vertex buffer, an index buffer rewritten on each flush, and
 * a shader that reads 16 textures (every WebGL2 GPU has that many). Freed
 * with the context, or with `signal`. All of it is made again on its
 * first use after a lost context comes back.
 *
 *   const sprites = batch(gpu, { capacity: 10_000, signal })
 */
export function batch(gpu: Cable, options: BatchOptions): Batch {
  const capacity = checkedCapacity(options.capacity, 'batch')
  const shaderProgram = program(gpu, shaders(UNITS, options.fragment), options)
  const white = whitePixel(gpu, options.signal)
  const parts = () => buffers(gpu, shaderProgram, capacity)
  const sizes = {
    capacity,
    vertices: capacity * VERTICES_PER_QUAD,
    indices: capacity * INDICES_PER_QUAD,
  }
  const made = batchFields<Batch>(
    gpu,
    shaderProgram,
    white,
    parts(),
    sizes,
    null,
    FLOATS,
  )
  keep(gpu, made, {
    remake: () => Object.assign(made, parts()),
    free: () => free(gpu.gl, made),
    signal: options.signal,
  })
  return made
}

/**
 * The texture units a batch reads, as Pixi's: WebGL2 promises at least
 * 16 to a fragment shader, so it is known without asking the GPU, which
 * can't answer while the context is lost.
 */
export const UNITS = 16

export function whitePixel(gpu: Cable, signal?: AbortSignal): Texture {
  const pixel = new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1)
  return texture(gpu, pixel, { scaleMode: 'nearest', signal })
}

/** Four points, `[x0, y0, … x3, y3]`. */
export type FourPoints = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]

/** What `addQuad` takes: the four corners in surface pixels, and how much of the texture. */
export interface QuadOptions {
  /** Top-left, top-right, bottom-right, bottom-left, as `[x0, y0, … x3, y3]`; y grows downwards. */
  readonly corners: FourPoints
  /**
   * Where each corner reads the texture, from 0 to 1, in the corners'
   * order (`[u0, v0, … u3, v3]`): the whole texture, upright, by default.
   * Corners that read a turned or mirrored rectangle draw it so.
   */
  readonly uv?: FourPoints
  /** Multiplies the texture, premultiplied as every colour: white by default. */
  readonly tint?: Color
}

/**
 * Adds one quad. When the batch is full, or holds as many textures as
 * there are units and this one is new, it draws what it has first; a
 * recording starts another draw call instead.
 *
 *   addQuad(sprites, image, { corners: [0, 0, 32, 0, 32, 32, 0, 32] })
 */
export function addQuad(
  target: Batch | Recording,
  texture: Texture,
  quad: QuadOptions,
): void {
  if (target.floats !== FLOATS) throw smoothOnly('addQuad')
  roomFor(target, VERTICES_PER_QUAD, INDICES_PER_QUAD)
  const unit = unitOf(target, texture, null)
  const uv = quad.uv ?? WHOLE
  const c = quad.corners
  const tint = quad.tint ?? WHITE
  const base = target.vertexCount
  {
    // The four corners straight into the vertex data: this runs once per sprite, every frame (measured: arrays made here were most of a 100k-particle frame)
    vertex(target, base, c[0], c[1], uv[0], uv[1], tint, unit)
    vertex(target, base + 1, c[2], c[3], uv[2], uv[3], tint, unit)
    vertex(target, base + 2, c[4], c[5], uv[4], uv[5], tint, unit)
    vertex(target, base + 3, c[6], c[7], uv[6], uv[7], tint, unit)
    target.vertexCount += VERTICES_PER_QUAD
  }
  {
    // Two triangles over them: 0 1 2 and 0 2 3
    const at = target.indexCount
    const ix = target.indexData
    ix[at] = ix[at + 3] = base
    ix[at + 1] = base + 1
    ix[at + 2] = ix[at + 4] = base + 2
    ix[at + 5] = base + 3
    target.indexCount += INDICES_PER_QUAD
  }
}

/** The whole texture, and no tint: what a quad gets when it says nothing. */
const WHOLE = [0, 0, 1, 0, 1, 1, 0, 1] as const
const WHITE: Color = [1, 1, 1, 1]

/** One vertex written at `at`: position, texture coordinate, tint and texture unit. */
function vertex(
  target: Batch | Recording,
  at: number,
  x: number,
  y: number,
  u: number,
  v: number,
  tint: Color,
  unit: number,
): void {
  const d = target.vertexData // plain consts, not a destructured pair: this runs four times per quad
  const o = at * FLOATS
  d[o] = x
  d[o + 1] = y
  d[o + 2] = u
  d[o + 3] = v
  d[o + 4] = tint[0]
  d[o + 5] = tint[1]
  d[o + 6] = tint[2]
  d[o + 7] = tint[3]
  d[o + 8] = unit
}

/** What `addTriangles` takes: the corners of every triangle, three by three. */
export interface TrianglesOptions {
  /** `[x0, y0, x1, y1, …]` in surface pixels (y down); every three points one triangle. */
  readonly positions: readonly number[]
  /** One `[u, v]` per point, 0 to 1 (or where in the gradient, with `gradient`): `[0, 0]` for all by default. */
  readonly uvs?: readonly number[]
  /** Multiplies the texture, premultiplied as every colour: white by default. */
  readonly tint?: Color
  /**
   * The texture is a gradient's colours, a strip from its start (left)
   * to its end (right), and each pixel works out where along it it is
   * from its `uvs`, as Canvas 2D does. `linear`: `u` is how far along.
   * `radial`: (u, v) is a point in the space where the start circle's
   * centre is (0, 0) with radius `r0` and the end circle's is (1, 0)
   * with radius `r0 + dr`; `concentric`: both centred on (0, 0). A pixel
   * takes the largest t whose circle, radius r0 + t·dr above 0 and
   * centre (t, 0) (radial) or (0, 0) (concentric), passes through it,
   * and none paints nothing (a cone's outside). Past the start and the
   * end, `spread`: `clamp` keeps the end colours, `repeat` starts again,
   * `mirror` goes back. None by default: the texture is a picture.
   */
  readonly gradient?:
    | { readonly kind: 'linear'; readonly spread: Spread }
    | {
        readonly kind: 'radial' | 'concentric'
        readonly spread: Spread
        readonly r0: number
        readonly dr: number
      }
}

/** What a gradient does past its start and end. */
type Spread = 'clamp' | 'repeat' | 'mirror'

/** How a unit's texture is read as a gradient's colours. */
type Gradient = NonNullable<TrianglesOptions['gradient']>

/**
 * Adds loose triangles to the same batch as the quads, so shapes and
 * sprites keep their order. No texture (`null`) draws them in the tint
 * alone. More triangles than the batch holds are drawn in turns.
 *
 *   addTriangles(shapes, null, { positions: [0, 0, 10, 0, 0, 10], tint: [1, 0, 0, 1] })
 */
export function addTriangles(
  target: Batch | Recording,
  texture: Texture | null,
  triangles: TrianglesOptions,
): void {
  if (target.floats !== FLOATS) throw smoothOnly('addTriangles')
  const points = triangles.positions.length / 2
  if (points % 3 !== 0) throw notTriangles(points)
  const { uvs } = triangles
  if (uvs && uvs.length !== triangles.positions.length)
    throw new Error(
      `cable: addTriangles got ${uvs.length} uv numbers for ${points} points; one [u, v] a point`,
    )
  const step = Math.floor((target.capacity * VERTICES_PER_QUAD) / 3) * 3 // the most points one draw holds
  const picture = texture ?? target.white
  const { gradient } = triangles
  if (gradient && gradient.kind !== 'linear') {
    const { r0, dr } = gradient
    if (!(r0 >= 0 && Number.isFinite(r0) && Number.isFinite(dr)))
      throw new Error(
        `cable: addTriangles: a ${gradient.kind} gradient's r0 is ${r0} and its dr ${dr}; r0 is a radius, 0 or more, and dr a number`,
      )
  }
  for (let first = 0; first < points; first += step)
    addChunk(target, picture, triangles, [
      first,
      Math.min(step, points - first),
    ])
}

const smoothOnly = (call: string) =>
  new Error(
    `cable: ${call}: this batch holds smooth shapes, and only addSmooth writes them; draw quads and triangles with a batch of their own`,
  )

const notTriangles = (points: number) =>
  new Error(
    `cable: addTriangles got ${points} points; triangles come three by three`,
  )

/** Points `first` to `first + count` of the triangles, in one draw's room. */
function addChunk(
  target: Batch | Recording,
  texture: Texture,
  triangles: TrianglesOptions,
  [first, count]: [number, number],
): void {
  roomFor(target, count, count)
  const unit = unitOf(target, texture, triangles.gradient ?? null)
  const { positions, uvs } = triangles
  const tint = triangles.tint ?? WHITE
  const base = target.vertexCount
  // read in place, not sliced into arrays: a shape's every point passes here every frame (measured: the copies were most of a large SVG's frame)
  for (let i = 0; i < count; i++) {
    const p = (first + i) * 2
    const u = uvs ? uvs[p]! : 0
    const v = uvs ? uvs[p + 1]! : 0
    vertex(target, base + i, positions[p]!, positions[p + 1]!, u, v, tint, unit)
    target.indexData[target.indexCount + i] = base + i
  }
  target.vertexCount += count
  target.indexCount += count
}

/** How a batch's flushes draw: its `draw` field. */
export interface FlushOptions {
  /** A framebuffer to draw into; the surface when left out. */
  readonly target?: Framebuffer
  /** Values for the batch's own fragment shader's uniforms, by name. */
  readonly uniforms?: Readonly<Record<string, UniformValue>>
  /** How it mixes with what's there: `normal` by default. */
  readonly blend?: BlendMode
  /** Its part in a stencil mask: none by default. */
  readonly stencil?: Stencil
  /**
   * Every vertex moved to the nearest corner of a grid of `size` × `size`
   * target pixels with a corner at `origin` (y down), in the vertex
   * shader, as Pixi's `roundPixels`: pixel art never lands between two
   * pixels. `{ size: 1, origin: [0, 0] }` rounds to whole pixels. Off by
   * default.
   */
  readonly pixelGrid?: PixelGrid
}

/** A grid vertices snap to: its cell's side and one of its corners, in target pixels. */
export interface PixelGrid {
  readonly size: number
  readonly origin: readonly [number, number]
}

/**
 * Draws what was added, as `batch.draw` says (plainly into the surface
 * by default), and empties the batch, also when the draw throws (a
 * texture freed while the batch held it): what it held would throw
 * again on every flush after. While the context is lost it only
 * empties it.
 *
 *   flush(sprites)
 */
export function flush(batch: Batch | SmoothBatch): void {
  if (batch.recorded)
    throw new Error('cable: flush: this is a recording; draw it with replay')
  if (batch.indexCount === 0) return
  const { gpu } = batch
  const { gl } = gpu
  try {
    if (!gl.isContextLost()) {
      // made again first if the context came back since its last draw, then drawn
      aim(gpu, batch.draw.target)
      current(gpu, batch.program)
      current(gpu, batch)
      upload(gl, batch)
      drawBatch(gl, batch)
    }
  } finally {
    // emptied, and the plain state back, whether the draw threw or not
    gl.bindVertexArray(null)
    resetState(gl)
    batch.vertexCount = 0
    batch.indexCount = 0
    batch.textures.length = 0
    batch.gradients.length = 0
  }
}

/**
 * A batch draws what is there first when `verticesNeeded` and
 * `indicesNeeded` more wouldn't fit. A recording starts another draw
 * call past one call's room, and grows (doubling) to hold them.
 */
export function roomFor(
  target: BatchOrRecording,
  verticesNeeded: number,
  indicesNeeded: number,
): void {
  if (target.recorded === null) {
    const full =
      target.vertexCount + verticesNeeded > target.capacity * VERTICES_PER_QUAD
    if (full || target.indexCount + indicesNeeded > target.indexData.length)
      flush(target)
    return
  }
  const { recorded } = target
  if (recorded.sealed) throw sealedAlready()
  const inCall = target.vertexCount - recorded.start.vertices + verticesNeeded
  if (inCall > target.capacity * VERTICES_PER_QUAD) cut(target, recorded)
  const floatsNeeded = (target.vertexCount + verticesNeeded) * target.floats
  if (floatsNeeded > target.vertexData.length) {
    const vertexData = new Float32Array(
      Math.max(floatsNeeded, 2 * target.vertexData.length),
    )
    vertexData.set(target.vertexData)
    target.vertexData = vertexData
  }
  const count = target.indexCount + indicesNeeded
  if (count > target.indexData.length) {
    const size = Math.max(count, 2 * target.indexData.length)
    const indexData = new Uint32Array(size)
    indexData.set(target.indexData)
    target.indexData = indexData
  }
}

/**
 * The unit of the texture read this way in this draw: already there, a
 * free one, or after drawing (a recording: another call) to free them all.
 */
export function unitOf(
  target: BatchOrRecording,
  texture: Texture,
  gradient: Gradient | null,
): number {
  const { textures, gradients } = target
  // its radii as the GPU reads them, 32-bit floats: two gradients worked out apart (one per shape) share a unit when they differ only past that
  const kept: Gradient | null =
    gradient && gradient.kind !== 'linear'
      ? {
          ...gradient,
          r0: Math.fround(gradient.r0),
          dr: Math.fround(gradient.dr),
        }
      : gradient
  // plain comparisons, not a helper: every quad passes here
  for (let unit = 0; unit < textures.length; unit++) {
    if (textures[unit] !== texture) continue
    const there = gradients[unit]!
    if (there === kept) return unit // both null: a picture
    if (!there || !kept) continue
    if (there.kind !== kept.kind || there.spread !== kept.spread) continue
    if (there.kind === 'linear' || kept.kind === 'linear') return unit
    if (there.r0 === kept.r0 && there.dr === kept.dr) return unit
  }
  if (textures.length === target.units) {
    if (target.recorded) cut(target, target.recorded)
    else flush(target)
  }
  gradients.push(kept)
  textures.push(texture)
  return textures.length - 1
}

function upload(gl: WebGL2RenderingContext, batch: Batch | SmoothBatch): void {
  const usedFloats = batch.vertexCount * batch.floats
  gl.bindBuffer(gl.ARRAY_BUFFER, batch.vertexBuffer)
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.vertexData.subarray(0, usedFloats))
  const indices = batch.indexData.subarray(0, batch.indexCount)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, batch.indexBuffer)
  gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, indices)
}

function drawBatch(
  gl: WebGL2RenderingContext,
  batch: Batch | SmoothBatch,
): void {
  const shaderProgram = batch.program
  const drawOptions = batch.draw
  gl.useProgram(shaderProgram.handle)
  targetUniforms(gl, batch.gpu, shaderProgram, drawOptions)
  {
    // a batch's points are where they are drawn already: no matrix, no tint over them (a recording's replay sets them)
    const matrix = shaderProgram.uniforms.get('u_matrix')!.location
    gl.uniformMatrix3fv(matrix, false, [1, 0, 0, 0, 1, 0, 0, 0, 1])
    const tint = shaderProgram.uniforms.get('u_tint') // a fragment of its own that reads no v_tint leaves it out of the program
    if (tint) gl.uniform4fv(tint.location, WHITE)
  }
  setUniformValues(gl, shaderProgram, drawOptions.uniforms ?? {})
  bindUnits(gl, batch.gpu, shaderProgram, batch.textures, batch.gradients)
  {
    // the draw call, under the blend and stencil asked for (flush puts the plain state back)
    useBlend(gl, drawOptions.blend)
    useStencil(gl, drawOptions.stencil)
    gl.bindVertexArray(batch.vertexArray)
    gl.drawElements(gl.TRIANGLES, batch.indexCount, gl.UNSIGNED_INT, 0)
  }
}

/** The target's size and which way its rows run, and the pixel grid: what a flush and a replay set alike. */
function targetUniforms(
  gl: WebGL2RenderingContext,
  gpu: Cable,
  shaderProgram: Program,
  options: Omit<FlushOptions, 'uniforms'>,
): void {
  const { width, height } = options.target?.texture ?? gpu.surface
  const resolution = shaderProgram.uniforms.get('u_resolution')!
  gl.uniform2f(resolution.location, width, height)
  const rows = shaderProgram.uniforms.get('u_ySign')!
  gl.uniform1f(rows.location, rowsBottomUpOf(options.target) ? -1 : 1) // y down onto rows bottom up, or top down
  // the pixel grid's corner and cell side; a side of 0 tells the shader not to snap
  const [x, y] = options.pixelGrid?.origin ?? [0, 0]
  const grid = shaderProgram.uniforms.get('u_grid') // a smooth recording's program has none: its edges are worked out where they land, not snapped
  if (grid) gl.uniform3f(grid.location, x, y, options.pixelGrid?.size ?? 0)
}

function bindUnits(
  gl: WebGL2RenderingContext,
  gpu: Cable,
  shaderProgram: Program,
  textures: readonly Texture[],
  gradients: readonly (Gradient | null)[],
): void {
  textures.forEach((texture, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    current(gpu, texture) // a texture made again is bound as it is made: in its own unit, not over another's
    gl.bindTexture(gl.TEXTURE_2D, texture.handle)
  })
  // a fragment of its own that never calls sampleTexture leaves its three uniforms out of the program: each is set only where it is
  const { uniforms } = shaderProgram
  // samplers past this draw's textures read unit 0: another unit may still hold a texture drawn into now (a pass's), and reading it is a feedback loop that drops the draw
  const used = textures.length
  const units = Int32Array.from({ length: UNITS }, (_, i) => (i < used ? i : 0))
  const samplers = uniforms.get('u_textures')
  if (samplers) gl.uniform1iv(samplers.location, units)
  const sharp = Int32Array.from({ length: UNITS }, (_, i) =>
    textures[i]?.scaleMode === 'sharp' ? 1 : 0,
  )
  const sharpUniform = uniforms.get('u_sharp')
  if (sharpUniform) gl.uniform1iv(sharpUniform.location, sharp)
  // how each unit is read, as the shader's u_paint: kind 0 a picture, 1 linear, 2 radial, 3 concentric; then the spread, r0 and dr
  const paint = new Float32Array(UNITS * 4)
  gradients.forEach((gradient, unit) => {
    if (!gradient) return
    const kind = KINDS.indexOf(gradient.kind) + 1
    const spread = SPREADS.indexOf(gradient.spread)
    const [r0, dr] =
      gradient.kind === 'linear' ? [0, 0] : [gradient.r0, gradient.dr]
    paint.set([kind, spread, r0, dr], unit * 4)
  })
  const paintUniform = uniforms.get('u_paint')
  if (paintUniform) gl.uniform4fv(paintUniform.location, paint)
}

/** Each kind as the shader's number for it, less one (0 is a picture). */
const KINDS: readonly Gradient['kind'][] = ['linear', 'radial', 'concentric']

/** Each spread as the shader's number for it. */
const SPREADS: readonly Spread[] = ['clamp', 'repeat', 'mirror']

/** The vertex array: where each attribute is in a vertex, and the index buffer. */
function buffers(gpu: Cable, shaderProgram: Program, capacity: number) {
  const { gl } = gpu
  const vertexArray = gl.createVertexArray()!
  gl.bindVertexArray(vertexArray)
  const vertexBuffer = emptyVertexBuffer(gl, capacity)
  layout(gl, shaderProgram)
  const indexBuffer = emptyIndexBuffer(gl, capacity)
  gl.bindVertexArray(null)
  return { vertexArray, vertexBuffer, indexBuffer }
}

/** An empty vertex buffer with room for `capacity` quads, rewritten on every flush. */
function emptyVertexBuffer(
  gl: WebGL2RenderingContext,
  capacity: number,
): WebGLBuffer {
  const handle = gl.createBuffer()!
  const bytes = capacity * VERTICES_PER_QUAD * FLOATS * BYTES_PER_NUMBER
  gl.bindBuffer(gl.ARRAY_BUFFER, handle)
  gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW)
  return handle
}

const LAYOUT: [name: string, size: number, offset: number][] = [
  ['a_position', 2, 0],
  ['a_uv', 2, 2],
  ['a_tint', 4, 4],
  ['a_texture', 1, 8],
]

function layout(gl: WebGL2RenderingContext, shaderProgram: Program): void {
  for (const [name, size, offset] of LAYOUT) {
    const location = shaderProgram.attributes.get(name)!
    const stride = FLOATS * BYTES_PER_NUMBER
    const start = offset * BYTES_PER_NUMBER
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, start)
  }
}

/** An empty index buffer with room for `capacity` quads' indices, rewritten on every flush. */
function emptyIndexBuffer(
  gl: WebGL2RenderingContext,
  capacity: number,
): WebGLBuffer {
  const handle = gl.createBuffer()!
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, handle)
  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    capacity * INDICES_PER_QUAD * BYTES_PER_NUMBER,
    gl.DYNAMIC_DRAW,
  )
  return handle
}

export function free(
  gl: WebGL2RenderingContext,
  made: ReturnType<typeof buffers>,
): void {
  gl.deleteVertexArray(made.vertexArray)
  gl.deleteBuffer(made.vertexBuffer)
  gl.deleteBuffer(made.indexBuffer)
}

/**
 * The batch's shaders. GLSL ES 3.00 can't pick a sampler by a varying
 * index, so `sampleTexture` asks each unit in turn; the fragment's own
 * part (`main`) comes after it.
 */
function shaders(units: number, own = DEFAULT_MAIN) {
  return { vertex: VERTEX, fragment: fragmentHeader(units) + own }
}

const DEFAULT_MAIN = 'void main() { color = sampleTexture(v_uv) * v_tint; }\n'

/**
 * `u_matrix` moves each point and `u_tint` multiplies its tint: a
 * recording's replay sets them, a flush leaves them at no change and
 * white. `u_grid`: the pixel grid's corner and cell side (0: no
 * snapping), after the matrix; `u_ySign`: -1 when the target's rows run
 * bottom up, 1 when its top row is first.
 */
const VERTEX = `#version 300 es
uniform vec2 u_resolution;
uniform mat3 u_matrix;
uniform vec4 u_tint;
uniform vec3 u_grid;
uniform float u_ySign;
in vec2 a_position;
in vec2 a_uv;
in vec4 a_tint;
in float a_texture;
out vec2 v_uv;
out vec4 v_tint;
flat out int v_texture;
vec2 snapped(vec2 position) {
  if (u_grid.z == 0.0) return position;
  return floor((position - u_grid.xy) / u_grid.z + 0.5) * u_grid.z + u_grid.xy;
}
void main() {
  vec2 placed = (u_matrix * vec3(a_position, 1.0)).xy;
  vec2 clip = snapped(placed) / u_resolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, clip.y * u_ySign, 0.0, 1.0);
  v_uv = a_uv;
  v_tint = a_tint * u_tint;
  v_texture = int(a_texture + 0.5);
}`

/**
 * Where along a unit's gradient (`paint`: kind, spread, r0, dr, as
 * `bindUnits` writes it) the point p is, its spread applied: false where
 * it paints nothing. Radial as Canvas 2D's: the t of the largest circle,
 * centre (d·t, 0) (d 1 radial, 0 concentric) and radius r0 + t·dr
 * above 0, through p; it solves
 * a·t² − 2b·t + c = 0, whose roots are (b ± √(b² − a·c)) / a, written so
 * neither loses its digits to a subtraction (q / a and c / q, q = b ±
 * √… with b's sign). With the centres apart, an a within 1e-6 of 0 (a
 * circle touching the other from inside, give or take the floats) leaves
 * one root, c / 2b. With one centre, a is −dr²: small but exact for
 * nearly equal circles, which the two roots handle; 0 only for equal
 * ones, which paint nothing (b is 0 too), as Canvas 2D says.
 */
const GRADIENT_T = `bool gradientT(highp vec2 p, highp vec4 paint, out highp float t) {
  t = p.x;
  if (paint.x > 1.5) {
    highp float d = paint.x < 2.5 ? 1.0 : 0.0;
    highp float r0 = paint.z;
    highp float dr = paint.w;
    highp float a = d - dr * dr;
    highp float b = p.x * d + r0 * dr;
    highp float c = dot(p, p) - r0 * r0;
    if (a == 0.0 || (d == 1.0 && abs(a) < 1e-6)) {
      if (b == 0.0) return false;
      t = c / (2.0 * b);
      if (r0 + t * dr <= 0.0) return false;
    } else {
      highp float disc = b * b - a * c;
      if (disc < 0.0) return false;
      highp float q = b + (b < 0.0 ? -sqrt(disc) : sqrt(disc));
      highp float one = q / a;
      highp float other = q == 0.0 ? one : c / q;
      t = max(one, other);
      if (r0 + t * dr <= 0.0) t = min(one, other);
      if (r0 + t * dr <= 0.0) return false;
    }
  }
  if (paint.y < 0.5) t = clamp(t, 0.0, 1.0);
  else if (paint.y < 1.5) t = fract(t);
  else t = 1.0 - abs(mod(t, 2.0) - 1.0);
  return true;
}
`

/**
 * Everything before a fragment's own part: inputs, output, and the
 * texture read. The uv is high precision: in medium (half floats, as
 * WebKit keeps them) its derivative is too coarse to tell 3 pixels per
 * texel from 2.9, and a gradient's place in it too coarse for 1024
 * colours. A `sharp` texture's unit (`u_sharp`) reads it where
 * sharp-bilinear says, with its size from `textureSize`. A gradient's
 * unit (`u_paint`, see `addTriangles`) reads its strip at the t the
 * pixel's uv gives, worked out in `gradientT`.
 */
export function fragmentHeader(units: number): string {
  const pick = Array.from(
    { length: units },
    (_, i) =>
      `${i ? 'else ' : ''}if (v_texture == ${i}) return texture(u_textures[${i}], u_sharp[${i}] ? sharpUv(uv, vec2(textureSize(u_textures[${i}], 0)), uvPerPixel) : uv);`,
  ).join('\n  ')
  // the two that depend on how many units it reads, filled in here
  return HEADER.replaceAll('UNITS', String(units)).replace('PICK', pick)
}

const HEADER = `#version 300 es
precision mediump float;
uniform sampler2D u_textures[UNITS];
uniform bool u_sharp[UNITS];
uniform highp vec4 u_paint[UNITS];
in highp vec2 v_uv;
in vec4 v_tint;
flat in int v_texture;
out vec4 color;
${SHARP_UV}
${GRADIENT_T}
vec4 sampleTexture(highp vec2 uv) {
  highp vec2 uvPerPixel = fwidth(uv); // before the branch: see sharpUv
  highp vec4 paint = u_paint[v_texture];
  if (paint.x > 0.0) {
    highp float t;
    if (!gradientT(uv, paint, t)) return vec4(0.0);
    uv = vec2(t, 0.5);
  }
  PICK
  return vec4(0.0);
}
`
