import type { TextureLike } from './backend'
import { COMMON, type Common } from './nodes'

/** A value a shader's uniform takes: a number, a vector, or a matrix written column by column. */
export type UniformValue = number | readonly number[] | Float32Array

/** How its vertices make shapes, as cable's `render` reads them. */
export type Primitive =
  | 'triangles'
  | 'triangle-strip'
  | 'triangle-fan'
  | 'lines'
  | 'line-strip'
  | 'points'

/**
 * A mesh drawn by a program of your own, as Pixi's `Mesh({ geometry,
 * shader })`: in the tree as any node (placed, ordered, faded, masked,
 * filtered, hit), its vertices and their attributes as you made them.
 * The program, buffers, indices and textures come from the GPU library
 * (cable's `program`, `buffer`, `indices`, `texture`) as values: island
 * only hands them on. Besides its own `uniforms`, the program is given,
 * where it reads them, Pixi's names: `uProjectionMatrix` (the target's
 * pixels to clip space), `uWorldTransformMatrix` (none: the identity),
 * `uTransformMatrix` (the node's own pixels to the target's) and
 * `uColor` (its tint times its alpha, premultiplied). `positions`, the
 * triangles it covers in its own pixels (three x, y pairs each), are
 * what its bounds and hit test read: the GPU's buffers can't be read
 * back. Drawn as `instances` copies, they cover all the copies.
 *
 *   const tri = shaderMesh(program, {
 *     attributes: { aPosition: { buffer: corners, size: 2 } },
 *     vertices: 3,
 *     positions: [0, 0, 100, 0, 50, 80],
 *   })
 */
export interface ShaderMesh extends Common {
  readonly kind: 'shaderMesh'
  program: unknown
  /** Its vertices' inputs by their GLSL names: a buffer, and how many numbers each vertex takes from it; with `instance`, each copy (`instances`) takes them instead. */
  attributes: Readonly<
    Record<string, { buffer: unknown; size: 1 | 2 | 3 | 4; instance?: boolean }>
  >
  /** Its own uniforms by their GLSL names: a name the program lacks throws when it is drawn. */
  uniforms: Readonly<Record<string, UniformValue>>
  /** Textures by the name of the sampler that reads them. */
  samplers: Readonly<Record<string, TextureLike>>
  /** How many vertices are drawn; with `indices`, how many indices are read. */
  vertices: number
  /** Triangles by default. */
  primitive: Primitive
  /** Which vertices make each shape (cable's `indices`); `null` draws them in order. */
  indices: unknown | null
  /** How many copies of its vertices one draw call makes, each reading the next value of its `instance` attributes: one by default. */
  instances: number
  /** The triangles it covers in its own pixels, three x, y pairs each: its bounds and what is hit. */
  positions: number[]
}

/** A mesh drawn by `program` (see `ShaderMesh`): its attributes, vertices and the triangles it covers given; the rest by default. */
export function shaderMesh(
  program: unknown,
  fields: Partial<Omit<ShaderMesh, 'kind' | 'program'>> &
    Pick<ShaderMesh, 'attributes' | 'vertices'>,
): ShaderMesh {
  return {
    ...COMMON(),
    uniforms: {},
    samplers: {},
    primitive: 'triangles',
    indices: null,
    instances: 1,
    positions: [],
    ...fields,
    program,
    kind: 'shaderMesh',
  }
}
