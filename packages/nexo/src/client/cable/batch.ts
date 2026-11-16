import { current, keep, type Cable } from './cable'
import type { Color } from './clear'
import { aim, type Framebuffer } from './framebuffer'
import { program, type Program } from './program'
import { setUniformValues, type UniformValue } from './render'
import { SHARP_UV } from './sharp'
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
const VERTICES_PER_QUAD = 4
const INDICES_PER_QUAD = 6

/** Many textured quads and triangles, drawn in as few calls as their textures allow. */
export interface Batch {
  readonly gpu: Cable
  /** Room for this many quads: `capacity × 4` vertices and `capacity × 6` indices. */
  readonly capacity: number
  readonly program: Program
  /** These three are made again on the batch's first use after a lost context comes back. */
  vertexArray: WebGLVertexArrayObject
  vertexBuffer: WebGLBuffer
  indexBuffer: WebGLBuffer
  readonly data: Float32Array
  readonly indexData: Uint32Array
  /** The textures in this draw, each in its own unit, by its index in the shader. */
  readonly textures: Texture[]
  readonly units: number
  /** A 1×1 white texture: what `addTriangles` draws with when given no texture. */
  readonly white: Texture
  vertices: number
  indices: number
}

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
 * Room for `capacity` quads (or the triangles that fit in the same room),
 * made once: a vertex buffer, an index buffer rewritten on each flush, and
 * a shader that reads 16 textures (every WebGL2 GPU has that many). Freed
 * with the context, or with `signal`. All of it is made again on its
 * first use after a lost context comes back.
 *
 *   const sprites = batch(gpu, { capacity: 10_000, signal })
 */
export function batch(gpu: Cable, options: BatchOptions): Batch {
  const shader = program(gpu, shaders(UNITS, options.fragment), options)
  const white = whitePixel(gpu, options.signal)
  const cpu = empty(options.capacity)
  const parts = () => buffers(gpu, shader, options.capacity)
  const made = { gpu, program: shader, units: UNITS, white, ...parts(), ...cpu }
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
const UNITS = 16

/** The CPU side: room for `capacity` quads, nothing yet. */
function empty(capacity: number) {
  const data = new Float32Array(capacity * VERTICES_PER_QUAD * FLOATS)
  const indexData = new Uint32Array(capacity * INDICES_PER_QUAD)
  return {
    capacity,
    data,
    indexData,
    textures: [] as Texture[],
    vertices: 0,
    indices: 0,
  }
}

function whitePixel(gpu: Cable, signal?: AbortSignal): Texture {
  const pixel = new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1)
  return texture(gpu, pixel, { scaleMode: 'nearest', signal })
}

/** What `addQuad` takes: the four corners in surface pixels, and how much of the texture. */
export interface QuadOptions {
  /** Top-left, top-right, bottom-right, bottom-left, as `[x0, y0, … x3, y3]`; y grows downwards. */
  readonly corners: readonly number[]
  /** `[u0, v0, u1, v1]` from 0 to 1: the whole texture by default. */
  readonly uv?: readonly number[]
  /** Multiplies the texture, premultiplied as every colour: white by default. */
  readonly tint?: Color
}

/**
 * Adds one quad. When the batch is full, or holds as many textures as
 * there are units and this one is new, it draws what it has first.
 *
 *   addQuad(sprites, image, { corners: [0, 0, 32, 0, 32, 32, 0, 32] })
 */
export function addQuad(
  target: Batch,
  texture: Texture,
  quad: QuadOptions,
): void {
  roomFor(target, VERTICES_PER_QUAD, INDICES_PER_QUAD)
  const slot = slotOf(target, texture)
  const uv = quad.uv ?? WHOLE
  const [u0, v0, u1, v1] = [uv[0]!, uv[1]!, uv[2]!, uv[3]!]
  const c = quad.corners
  const tint = quad.tint ?? WHITE
  const base = target.vertices
  {
    // The four corners straight into the vertex data: this runs once per sprite, every frame (measured: arrays made here were most of a 100k-particle frame)
    vertex(target, base, c[0]!, c[1]!, u0, v0, tint, slot)
    vertex(target, base + 1, c[2]!, c[3]!, u1, v0, tint, slot)
    vertex(target, base + 2, c[4]!, c[5]!, u1, v1, tint, slot)
    vertex(target, base + 3, c[6]!, c[7]!, u0, v1, tint, slot)
    target.vertices += VERTICES_PER_QUAD
  }
  {
    // Two triangles over them: 0 1 2 and 0 2 3
    const at = target.indices
    const ix = target.indexData
    ix[at] = ix[at + 3] = base
    ix[at + 1] = base + 1
    ix[at + 2] = ix[at + 4] = base + 2
    ix[at + 5] = base + 3
    target.indices += INDICES_PER_QUAD
  }
}

/** The whole texture, and no tint: what a quad gets when it says nothing. */
const WHOLE = [0, 0, 1, 1] as const
const WHITE: Color = [1, 1, 1, 1]

/** One vertex written at `at`: position, texture coordinate, tint and texture unit. */
function vertex(
  target: Batch,
  at: number,
  x: number,
  y: number,
  u: number,
  v: number,
  tint: Color,
  slot: number,
): void {
  const d = target.data // plain consts, not a destructured pair: this runs four times per quad
  const o = at * FLOATS
  d[o] = x
  d[o + 1] = y
  d[o + 2] = u
  d[o + 3] = v
  d[o + 4] = tint[0]
  d[o + 5] = tint[1]
  d[o + 6] = tint[2]
  d[o + 7] = tint[3]
  d[o + 8] = slot
}

/** What `addTriangles` takes: the corners of every triangle, three by three. */
export interface TrianglesOptions {
  /** `[x0, y0, x1, y1, …]` in surface pixels (y down); every three points one triangle. */
  readonly positions: readonly number[]
  /** One `[u, v]` per point, 0 to 1: `[0, 0]` for all by default. */
  readonly uvs?: readonly number[]
  /** Multiplies the texture, premultiplied as every colour: white by default. */
  readonly tint?: Color
}

/**
 * Adds loose triangles to the same batch as the quads, so shapes and
 * sprites keep their order. No texture (`null`) draws them in the tint
 * alone. More triangles than the batch holds are drawn in turns.
 *
 *   addTriangles(shapes, null, { positions: [0, 0, 10, 0, 0, 10], tint: [1, 0, 0, 1] })
 */
export function addTriangles(
  target: Batch,
  texture: Texture | null,
  triangles: TrianglesOptions,
): void {
  const points = triangles.positions.length / 2
  if (points % 3 !== 0) throw notTriangles(points)
  const step = Math.floor((target.capacity * VERTICES_PER_QUAD) / 3) * 3 // the most points one draw holds
  const picture = texture ?? target.white
  for (let first = 0; first < points; first += step)
    addChunk(target, picture, triangles, [
      first,
      Math.min(step, points - first),
    ])
}

const notTriangles = (points: number) =>
  new Error(
    `cable: addTriangles got ${points} points; triangles come three by three`,
  )

/** Points `first` to `first + count` of the triangles, in one draw's room. */
function addChunk(
  target: Batch,
  texture: Texture,
  triangles: TrianglesOptions,
  [first, count]: [number, number],
): void {
  roomFor(target, count, count)
  const slot = slotOf(target, texture)
  const span = [first * 2, (first + count) * 2] as const
  const points = triangles.positions.slice(...span)
  const uvs = triangles.uvs?.slice(...span) ?? new Array(count * 2).fill(0)
  const base = put(target, points, uvs, triangles.tint ?? WHITE, slot)
  for (let i = 0; i < count; i++)
    target.indexData[target.indices + i] = base + i
  target.indices += count
}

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
 * Draws what was added, into the surface or `target`, and empties the
 * batch. While the context is lost it only empties it.
 */
export function flush(source: Batch, options: FlushOptions = {}): void {
  if (source.indices === 0) return
  const { gpu } = source
  if (!gpu.gl.isContextLost()) {
    // made again first if the context came back since its last draw, then drawn
    aim(gpu, options.target)
    current(gpu, source.program)
    current(gpu, source)
    upload(gpu.gl, source)
    draw(gpu.gl, source, options)
  }
  Object.assign(source, { vertices: 0, indices: 0 })
  source.textures.length = 0
}

/** Draws what is there first when `vertices` and `indices` more wouldn't fit. */
function roomFor(target: Batch, vertices: number, indices: number): void {
  const full = target.vertices + vertices > target.capacity * VERTICES_PER_QUAD
  if (full || target.indices + indices > target.indexData.length) flush(target)
}

/** The texture's unit in this draw: already there, a free one, or after drawing to free them all. */
function slotOf(target: Batch, texture: Texture): number {
  const known = target.textures.indexOf(texture)
  if (known >= 0) return known
  if (target.textures.length === target.units) flush(target)
  return target.textures.push(texture) - 1
}

/** Writes the points' vertices after the last ones; returns the first one's number. */
function put(
  target: Batch,
  positions: readonly number[],
  uvs: readonly number[],
  tint: Color,
  slot: number,
): number {
  const base = target.vertices
  const count = positions.length / 2
  for (let i = 0; i < count; i++) {
    const [p, q] = [i * 2, i * 2 + 1]
    vertex(
      target,
      base + i,
      positions[p]!,
      positions[q]!,
      uvs[p]!,
      uvs[q]!,
      tint,
      slot,
    )
  }
  target.vertices += count
  return base
}

function upload(gl: WebGL2RenderingContext, source: Batch): void {
  const vertices = source.data.subarray(0, source.vertices * FLOATS)
  gl.bindBuffer(gl.ARRAY_BUFFER, source.vertexBuffer)
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices)
  const indices = source.indexData.subarray(0, source.indices)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, source.indexBuffer)
  gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, indices)
}

function draw(
  gl: WebGL2RenderingContext,
  source: Batch,
  options: FlushOptions,
): void {
  const { width, height } = options.target?.texture ?? source.gpu.surface
  gl.useProgram(source.program.handle)
  const resolution = source.program.uniforms.get('u_resolution')!
  gl.uniform2f(resolution.location, width, height)
  const rows = source.program.uniforms.get('u_ySign')!
  gl.uniform1f(rows.location, options.target?.topRowFirst ? 1 : -1) // y down onto rows bottom up, or top down
  {
    // the pixel grid's corner and cell side; a side of 0 tells the shader not to snap
    const [x, y] = options.pixelGrid?.origin ?? [0, 0]
    const grid = source.program.uniforms.get('u_grid')!
    gl.uniform3f(grid.location, x, y, options.pixelGrid?.size ?? 0)
  }
  setUniformValues(gl, source.program, options.uniforms ?? {})
  bindUnits(gl, source)
  drawWith(gl, source, options)
}

/** The draw call, under the blend and stencil asked for, then back to the plain state. */
function drawWith(
  gl: WebGL2RenderingContext,
  source: Batch,
  options: FlushOptions,
): void {
  useBlend(gl, options.blend)
  useStencil(gl, options.stencil)
  gl.bindVertexArray(source.vertexArray)
  gl.drawElements(gl.TRIANGLES, source.indices, gl.UNSIGNED_INT, 0)
  gl.bindVertexArray(null)
  resetState(gl)
}

function bindUnits(gl: WebGL2RenderingContext, source: Batch): void {
  source.textures.forEach((texture, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    current(source.gpu, texture) // a texture made again is bound as it is made: in its own unit, not over another's
    gl.bindTexture(gl.TEXTURE_2D, texture.handle)
  })
  // samplers past this draw's textures read unit 0: another unit may still hold a texture drawn into now (a pass's), and reading it is a feedback loop that drops the draw
  const used = source.textures.length
  const units = Int32Array.from({ length: source.units }, (_, i) =>
    i < used ? i : 0,
  )
  gl.uniform1iv(source.program.uniforms.get('u_textures')!.location, units)
  const sharp = Int32Array.from({ length: source.units }, (_, i) =>
    source.textures[i]?.scaleMode === 'sharp' ? 1 : 0,
  )
  gl.uniform1iv(source.program.uniforms.get('u_sharp')!.location, sharp)
}

/** The vertex array: where each attribute is in a vertex, and the index buffer. */
function buffers(gpu: Cable, shader: Program, capacity: number) {
  const { gl } = gpu
  const vertexArray = gl.createVertexArray()!
  gl.bindVertexArray(vertexArray)
  const vertexBuffer = vertices(gl, capacity)
  layout(gl, shader)
  const indexBuffer = indices(gl, capacity)
  gl.bindVertexArray(null)
  return { vertexArray, vertexBuffer, indexBuffer }
}

/** An empty vertex buffer with room for `capacity` quads, rewritten on every flush. */
function vertices(gl: WebGL2RenderingContext, capacity: number): WebGLBuffer {
  const handle = gl.createBuffer()!
  const bytes = capacity * VERTICES_PER_QUAD * FLOATS * 4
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

function layout(gl: WebGL2RenderingContext, shader: Program): void {
  for (const [name, size, offset] of LAYOUT) {
    const location = shader.attributes.get(name)!
    const [stride, start] = [FLOATS * 4, offset * 4] // in bytes
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, start)
  }
}

/** An empty index buffer with room for `capacity` quads' indices, rewritten on every flush. */
function indices(gl: WebGL2RenderingContext, capacity: number): WebGLBuffer {
  const handle = gl.createBuffer()!
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, handle)
  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    capacity * INDICES_PER_QUAD * 4,
    gl.DYNAMIC_DRAW,
  )
  return handle
}

function free(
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

/** `u_grid`: the pixel grid's corner and cell side (0: no snapping); `u_ySign`: -1 when the target's rows run bottom up, 1 when its top row is first. */
const VERTEX = `#version 300 es
uniform vec2 u_resolution;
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
  vec2 clip = snapped(a_position) / u_resolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, clip.y * u_ySign, 0.0, 1.0);
  v_uv = a_uv;
  v_tint = a_tint;
  v_texture = int(a_texture + 0.5);
}`

/**
 * Everything before a fragment's own part: inputs, output, and the
 * texture read. The uv is high precision: in medium (half floats, as
 * WebKit keeps them) its derivative is too coarse to tell 3 pixels per
 * texel from 2.9. A `sharp` texture's unit (`u_sharp`) reads it where
 * sharp-bilinear says, with its size from `textureSize`.
 */
function fragmentHeader(units: number): string {
  const pick = Array.from(
    { length: units },
    (_, i) =>
      `${i ? 'else ' : ''}if (v_texture == ${i}) return texture(u_textures[${i}], u_sharp[${i}] ? sharpUv(uv, vec2(textureSize(u_textures[${i}], 0)), uvPerPixel) : uv);`,
  ).join('\n  ')
  return HEADER.replaceAll('UNITS', String(units))
    .replace('SHARP_UV', SHARP_UV)
    .replace('PICK', pick)
}

const HEADER = `#version 300 es
precision mediump float;
uniform sampler2D u_textures[UNITS];
uniform bool u_sharp[UNITS];
in highp vec2 v_uv;
in vec4 v_tint;
flat in int v_texture;
out vec4 color;
SHARP_UV
vec4 sampleTexture(highp vec2 uv) {
  highp vec2 uvPerPixel = fwidth(uv); // before the branch: see SHARP_UV
  PICK
  return vec4(0.0);
}
`
