import type { Buffer } from './buffer'
import type { Cable } from './cable'
import { aim, type Framebuffer } from './framebuffer'
import type { Program, Uniform } from './program'
import type { Texture } from './texture'

/** One attribute: a buffer, and how many numbers each vertex takes from it (2 for a 2D point). */
export interface Attribute {
  readonly buffer: Buffer
  readonly size: 1 | 2 | 3 | 4
}

/** A uniform's value: a number, a vector, or a matrix written column by column. */
export type UniformValue = number | readonly number[] | Float32Array

/** How vertices make shapes. */
export type Primitive =
  | 'triangles'
  | 'triangle-strip'
  | 'triangle-fan'
  | 'lines'
  | 'line-strip'
  | 'points'

/** One draw: a program, its inputs by their GLSL names, and how many vertices. */
export interface Draw {
  readonly program: Program
  readonly attributes: Readonly<Record<string, Attribute>>
  readonly uniforms?: Readonly<Record<string, UniformValue>>
  /** Textures by the name of the sampler that reads them. */
  readonly samplers?: Readonly<Record<string, Texture>>
  readonly vertices: number
  readonly primitive?: Primitive
  /** A framebuffer to draw into; the surface when left out. */
  readonly target?: Framebuffer
}

/**
 * One draw call: the program with its attributes, uniforms and samplers,
 * `vertices` vertices as `primitive` (triangles by default), into the surface or
 * `target`. A name the program doesn't have throws, naming it: a typo
 * would otherwise draw nothing, silently.
 *
 *   render(gpu, { program: shader, attributes: { a_position: { buffer: quad, size: 2 } }, vertices: 6 })
 */
export function render(gpu: Cable, draw: Draw): void {
  const { gl } = gpu
  aim(gpu, draw.target)
  gl.useProgram(draw.program.handle)
  bindAttributes(gl, draw)
  setUniforms(gl, draw)
  bindTextures(gl, draw)
  gl.drawArrays(gl[PRIMITIVES[draw.primitive ?? 'triangles']], 0, draw.vertices)
}

const PRIMITIVES = {
  triangles: 'TRIANGLES',
  'triangle-strip': 'TRIANGLE_STRIP',
  'triangle-fan': 'TRIANGLE_FAN',
  lines: 'LINES',
  'line-strip': 'LINE_STRIP',
  points: 'POINTS',
} as const

function bindAttributes(gl: WebGL2RenderingContext, draw: Draw): void {
  for (const [name, { buffer, size }] of Object.entries(draw.attributes)) {
    const location = known(draw.program.attributes, name, 'attribute')
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer.handle)
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0)
  }
}

/** Sets each value on `program`'s uniform of that name; an unknown name throws, naming those it has. */
export function setUniformValues(
  gl: WebGL2RenderingContext,
  program: Program,
  values: Readonly<Record<string, UniformValue>>,
): void {
  for (const [name, value] of Object.entries(values))
    writeUniform(gl, known(program.uniforms, name, 'uniform'), value)
}

function setUniforms(gl: WebGL2RenderingContext, draw: Draw): void {
  setUniformValues(gl, draw.program, draw.uniforms ?? {})
}

/** Each texture in its own unit, the sampler told which. */
function bindTextures(gl: WebGL2RenderingContext, draw: Draw): void {
  Object.entries(draw.samplers ?? {}).forEach(([name, texture], unit) => {
    const { location } = known(draw.program.uniforms, name, 'sampler')
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture.handle)
    gl.uniform1i(location, unit)
  })
}

function known<T>(
  found: ReadonlyMap<string, T>,
  name: string,
  what: string,
): T {
  const value = found.get(name)
  if (value !== undefined) return value
  const names = [...found.keys()].join(', ') || 'none'
  throw new Error(
    `cable: the program has no ${what} "${name}" (it has: ${names})`,
  )
}

/** The setter for each GLSL type a value can be. */
function writeUniform(
  gl: WebGL2RenderingContext,
  { location, type }: Uniform,
  value: UniformValue,
): void {
  const v = typeof value === 'number' ? [value] : value
  const write = WRITERS(gl)[type]
  if (!write)
    throw new Error(
      `cable: a uniform of GL type 0x${type.toString(16)} can't be set by render`,
    )
  write(location, v as Float32List)
}

function WRITERS(
  gl: WebGL2RenderingContext,
): Record<number, (l: WebGLUniformLocation, v: Float32List) => void> {
  return {
    [gl.FLOAT]: (l, v) => gl.uniform1fv(l, v),
    [gl.FLOAT_VEC2]: (l, v) => gl.uniform2fv(l, v),
    [gl.FLOAT_VEC3]: (l, v) => gl.uniform3fv(l, v),
    [gl.FLOAT_VEC4]: (l, v) => gl.uniform4fv(l, v),
    [gl.FLOAT_MAT3]: (l, v) => gl.uniformMatrix3fv(l, false, v),
    [gl.FLOAT_MAT4]: (l, v) => gl.uniformMatrix4fv(l, false, v),
    [gl.INT]: (l, v) => gl.uniform1iv(l, Int32Array.from(v)),
    [gl.BOOL]: (l, v) => gl.uniform1iv(l, Int32Array.from(v)),
  }
}
