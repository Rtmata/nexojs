import { freeWith, type Cable } from './cable'
import type { Color } from './clear'
import { aim, type Framebuffer } from './framebuffer'
import { program, type Program } from './program'
import type { Texture } from './texture'

/** Floats per vertex: x, y, u, v, the tint's r, g, b, a, and which texture. */
const FLOATS = 9
const VERTICES_PER_QUAD = 4
const INDICES_PER_QUAD = 6

/** Many textured quads, drawn in as few calls as their textures allow. */
export interface Batch {
  readonly gpu: Cable
  readonly capacity: number
  readonly program: Program
  readonly vertexArray: WebGLVertexArrayObject
  readonly vertexBuffer: WebGLBuffer
  readonly data: Float32Array
  /** The textures in this draw, each in its own unit, by its index in the shader. */
  readonly textures: Texture[]
  readonly units: number
  quads: number
}

/**
 * Room for `capacity` quads, made once: a vertex buffer, the indices that
 * make each quad two triangles, and a shader that reads up to as many
 * textures as the GPU has units (16 at most). Freed with the context, or
 * with `signal`.
 *
 *   const sprites = batch(gpu, { capacity: 10_000, signal })
 */
export function batch(
  gpu: Cable,
  options: { readonly capacity: number; readonly signal?: AbortSignal },
): Batch {
  const units = unitsOf(gpu.gl)
  const shader = program(gpu, shaders(units), options)
  const made = buffers(gpu, shader, options.capacity)
  freeWith(gpu, options.signal, () => free(gpu.gl, made))
  return { gpu, program: shader, units, ...made, ...empty(options.capacity) }
}

/** The CPU side: room for `capacity` quads, none yet. */
function empty(capacity: number) {
  const data = new Float32Array(capacity * VERTICES_PER_QUAD * FLOATS)
  return { capacity, data, textures: [] as Texture[], quads: 0 }
}

/** The texture units a fragment shader can read, 16 at most (as Pixi). */
function unitsOf(gl: WebGL2RenderingContext): number {
  return Math.min(16, gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) as number)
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
  if (target.quads === target.capacity) flush(target)
  const slot = slotOf(target, texture)
  write(target, quad, slot)
  target.quads++
}

/** Draws what was added, into the surface or `target`, and empties the batch. */
export function flush(
  source: Batch,
  options: { readonly target?: Framebuffer } = {},
): void {
  if (source.quads === 0) return
  const { gl } = source.gpu
  aim(source.gpu, options.target)
  upload(gl, source)
  draw(gl, source, options.target)
  source.quads = 0
  source.textures.length = 0
}

/** The texture's unit in this draw: already there, a free one, or after drawing to free them all. */
function slotOf(target: Batch, texture: Texture): number {
  const known = target.textures.indexOf(texture)
  if (known >= 0) return known
  if (target.textures.length === target.units) flush(target)
  return target.textures.push(texture) - 1
}

/** The quad's four vertices, at its place in the data. */
function write(target: Batch, quad: QuadOptions, slot: number): void {
  const [u0, v0, u1, v1] = quad.uv ?? [0, 0, 1, 1]
  const uvs = [u0, v0, u1, v0, u1, v1, u0, v1] as number[]
  const tint = quad.tint ?? [1, 1, 1, 1]
  const at = target.quads * VERTICES_PER_QUAD * FLOATS
  for (let i = 0; i < VERTICES_PER_QUAD; i++) {
    const vertex = [...pair(quad.corners, i), ...pair(uvs, i), ...tint, slot]
    target.data.set(vertex, at + i * FLOATS)
  }
}

/** The i-th pair of a flat `[x0, y0, x1, y1, …]` list. */
const pair = (list: readonly number[], i: number) => [
  list[i * 2]!,
  list[i * 2 + 1]!,
]

function upload(gl: WebGL2RenderingContext, source: Batch): void {
  const used = source.data.subarray(
    0,
    source.quads * VERTICES_PER_QUAD * FLOATS,
  )
  gl.bindBuffer(gl.ARRAY_BUFFER, source.vertexBuffer)
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, used)
}

function draw(
  gl: WebGL2RenderingContext,
  source: Batch,
  target?: Framebuffer,
): void {
  const { width, height } = target?.texture ?? source.gpu.surface
  gl.useProgram(source.program.handle)
  const resolution = source.program.uniforms.get('u_resolution')!
  gl.uniform2f(resolution.location, width, height)
  bindUnits(gl, source)
  gl.bindVertexArray(source.vertexArray)
  const count = source.quads * INDICES_PER_QUAD
  gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0)
  gl.bindVertexArray(null)
}

function bindUnits(gl: WebGL2RenderingContext, source: Batch): void {
  source.textures.forEach((texture, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture.handle)
  })
  const units = Int32Array.from({ length: source.units }, (_, i) => i)
  gl.uniform1iv(source.program.uniforms.get('u_textures')!.location, units)
}

/** The vertex array: where each attribute is in a vertex, and the indices of every quad. */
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

/** Two triangles per quad, 0-1-2 and 0-2-3, for every quad there is room for. */
function indices(gl: WebGL2RenderingContext, capacity: number): WebGLBuffer {
  const data = new Uint32Array(capacity * INDICES_PER_QUAD)
  for (let q = 0; q < capacity; q++)
    data.set(
      [0, 1, 2, 0, 2, 3].map((i) => q * 4 + i),
      q * INDICES_PER_QUAD,
    )
  const handle = gl.createBuffer()!
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, handle)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW)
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
 * index, so the fragment shader asks each unit in turn.
 */
function shaders(units: number) {
  const pick = Array.from(
    { length: units },
    (_, i) =>
      `${i ? 'else ' : ''}if (t == ${i}) color = texture(u_textures[${i}], v_uv);`,
  ).join('\n  ')
  return { vertex: VERTEX, fragment: fragment(units, pick) }
}

const VERTEX = `#version 300 es
uniform vec2 u_resolution;
in vec2 a_position;
in vec2 a_uv;
in vec4 a_tint;
in float a_texture;
out vec2 v_uv;
out vec4 v_tint;
flat out int v_texture;
void main() {
  vec2 clip = a_position / u_resolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = a_uv;
  v_tint = a_tint;
  v_texture = int(a_texture + 0.5);
}`

function fragment(units: number, pick: string): string {
  return FRAGMENT.replace('UNITS', String(units)).replace('PICK', pick)
}

const FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D u_textures[UNITS];
in vec2 v_uv;
in vec4 v_tint;
flat in int v_texture;
out vec4 color;
void main() {
  int t = v_texture;
  PICK
  color *= v_tint;
}`
