import type { PixelGrid } from './batch'
import { current, keep, type Cable } from './cable'
import type { Color } from './clear'
import { aim, type Framebuffer } from './framebuffer'
import { program, type Program } from './program'
import { setUniformValues } from './render'
import { SHARP_UV } from './sharp'
import {
  resetState,
  useBlend,
  useStencil,
  type BlendMode,
  type Stencil,
} from './state'
import type { Texture } from './texture'

/**
 * Particles' fields as columns, one typed array per field: particle `i`
 * is `x[i]`, `y[i]`, … `tint` is `0xRRGGBB`; `frame` is an index in the
 * frames a draw is given.
 */
export interface ParticleColumns {
  readonly x: Float32Array
  readonly y: Float32Array
  readonly rotation: Float32Array
  readonly scaleX: Float32Array
  readonly scaleY: Float32Array
  readonly anchorX: Float32Array
  readonly anchorY: Float32Array
  readonly tint: Uint32Array
  readonly alpha: Float32Array
  readonly frame: Uint32Array
}

export type ParticleColumn = keyof ParticleColumns

/**
 * Particles' own room on the GPU (Pixi's `ParticleBuffer`): a buffer per
 * column, each read once per particle (instanced), so a column is copied
 * as it is, with no packing on the CPU; and the frames, one texel each.
 * Measured (particles.bench.ts, 100 000 bouncing and spinning): 0.9 ms
 * of CPU a frame copying position and rotation, 1.3 copying every column;
 * Pixi's packed buffers 3.9 and 7.7; corners worked out per particle on
 * the CPU through the batch, 14.1.
 */
export interface ParticleBuffers {
  readonly gpu: Cable
  readonly capacity: number
  readonly program: Program
  /** These three are made again on the first draw after a lost context comes back, which copies every column and the frames. */
  vertexArray: WebGLVertexArrayObject
  columns: Readonly<Record<ParticleColumn, WebGLBuffer>>
  /** `[x, y, width, height]` in texture pixels, a texel per frame. */
  frames: WebGLTexture
  /** Whether a draw has copied every column and the frames into these buffers: until one has, a draw copies them all, whatever `upload` says. */
  filled: boolean
}

/**
 * Room for `capacity` particles on the GPU, made once. Freed with the
 * context, or with `signal`.
 *
 *   const room = particleBuffers(gpu, { capacity: 10_000, signal })
 */
export function particleBuffers(
  gpu: Cable,
  options: { readonly capacity: number; readonly signal?: AbortSignal },
): ParticleBuffers {
  const { gl } = gpu
  const { capacity, signal } = options
  const shaderProgram = program(
    gpu,
    { vertex: VERTEX, fragment: FRAGMENT },
    options,
  )
  const parts = () => {
    current(gpu, shaderProgram) // its attributes' places are read below
    const vertexArray = gl.createVertexArray()!
    const columns = {} as Record<ParticleColumn, WebGLBuffer> // filled below, one for each of COLUMN_NAMES: every column
    {
      // a buffer per column, read once per particle: whole numbers as whole numbers
      gl.bindVertexArray(vertexArray)
      for (const name of COLUMN_NAMES) {
        const integer = COLUMNS[name]
        const handle = gl.createBuffer()!
        gl.bindBuffer(gl.ARRAY_BUFFER, handle)
        gl.bufferData(gl.ARRAY_BUFFER, capacity * 4, gl.DYNAMIC_DRAW)
        const at = shaderProgram.attributes.get(`a_${name}`)!
        gl.enableVertexAttribArray(at)
        if (integer) gl.vertexAttribIPointer(at, 1, gl.UNSIGNED_INT, 0, 0)
        else gl.vertexAttribPointer(at, 1, gl.FLOAT, false, 0, 0)
        gl.vertexAttribDivisor(at, 1)
        columns[name] = handle
      }
      gl.bindVertexArray(null)
    }
    const frames = gl.createTexture()!
    {
      // read texel by texel: no filtering, no mipmaps
      gl.bindTexture(gl.TEXTURE_2D, frames)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    }
    return { vertexArray, columns, frames, filled: false } // new and empty: the next draw copies everything
  }
  const made = { gpu, capacity, program: shaderProgram, ...parts() }
  keep(gpu, made, {
    remake: () => Object.assign(made, parts()),
    free: () => {
      gl.deleteVertexArray(made.vertexArray)
      for (const handle of Object.values(made.columns)) gl.deleteBuffer(handle)
      gl.deleteTexture(made.frames)
    },
    signal,
  })
  return made
}

/** Every column, and whether it holds whole numbers: one for each of `ParticleColumns`' fields, or it doesn't compile. */
const COLUMNS = {
  x: false,
  y: false,
  rotation: false,
  scaleX: false,
  scaleY: false,
  anchorX: false,
  anchorY: false,
  tint: true,
  alpha: false,
  frame: true,
} as const satisfies Record<ParticleColumn, boolean>

const COLUMN_NAMES = Object.keys(COLUMNS) as ParticleColumn[] // COLUMNS' keys: every column, as `satisfies` checks

/** What `drawParticles` takes: the columns, which to copy now, where to draw and how. */
export interface DrawParticlesOptions {
  readonly columns: ParticleColumns
  /** How many particles: the first `count` entries of each column. */
  readonly count: number
  /** The columns copied to the GPU before this draw; the others keep what an earlier draw copied. */
  readonly upload: readonly ParticleColumn[]
  /** `[x, y, width, height]` in texture pixels, by the `frame` column's index; copied when `frame` is. */
  readonly frames: readonly (readonly [number, number, number, number])[]
  /** From the particles' space to target pixels (y down): `[a, b, c, d, tx, ty]`. */
  readonly matrix: readonly [number, number, number, number, number, number]
  /** Multiplies every particle, premultiplied as every colour: white by default. */
  readonly tint?: Color
  /** A framebuffer to draw into; the surface when left out. */
  readonly target?: Framebuffer
  readonly blend?: BlendMode
  readonly stencil?: Stencil
  /** Every vertex snapped to this grid, as `flush`'s. */
  readonly pixelGrid?: PixelGrid
}

/**
 * Draws `count` particles of `texture` in one call, in their order (a
 * later one on top). Each is a quad of its frame (over the texture's
 * resolution), scaled and turned
 * around its anchor and placed at its x, y, worked out on the GPU from
 * the columns, then put through `matrix`. A particle with no alpha
 * covers nothing, not even a mask's stencil. While the context is lost
 * it draws nothing; the first draw, and the first after it comes back,
 * copy every column and the frames, whatever `upload` says.
 *
 *   drawParticles(room, spark, { columns, count, upload: ['x', 'y'], frames, matrix: [1, 0, 0, 1, 0, 0] })
 */
export function drawParticles(
  particles: ParticleBuffers,
  texture: Texture,
  options: DrawParticlesOptions,
): void {
  const { count, columns } = options
  if (count > particles.capacity)
    throw new RangeError(
      `cable: drawParticles got ${count} particles for room for ${particles.capacity}; make the buffers with a larger capacity`,
    )
  const { gpu, program } = particles
  const { gl } = gpu
  if (count === 0 || gl.isContextLost()) return
  current(gpu, particles) // buffers made again come back empty: not filled
  const upload = particles.filled ? options.upload : COLUMN_NAMES
  {
    // the columns asked for, as they are: a copy of the first `count` entries each
    for (const name of upload) {
      gl.bindBuffer(gl.ARRAY_BUFFER, particles.columns[name])
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, columns[name], 0, count)
    }
  }
  if (upload.includes('frame')) {
    // the frames, a texel each; not premultiplied: these are numbers, not colours
    const most = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    if (options.frames.length > most)
      throw new RangeError(
        `cable: drawParticles got ${options.frames.length} frames; this GPU holds ${most} at most`,
      )
    const frameCount = options.frames.length
    const frameTexels = new Float32Array(frameCount * 4)
    options.frames.forEach((frame, i) => frameTexels.set(frame, i * 4))
    gl.bindTexture(gl.TEXTURE_2D, particles.frames)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      frameCount,
      1,
      0,
      gl.RGBA,
      gl.FLOAT,
      frameTexels,
    )
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  }
  particles.filled = true
  aim(gpu, options.target)
  current(gpu, program)
  gl.useProgram(program.handle)
  {
    // where and how: the target's size, the matrix, the grid, the tint, the texture's size and units
    const { width, height } = options.target?.texture ?? gpu.surface
    const [a, b, c, d, tx, ty] = options.matrix
    const grid = options.pixelGrid
    setUniformValues(gl, program, {
      u_resolution: [width, height],
      u_ySign: (options.target?.texture.rowsBottomUp ?? true) ? -1 : 1, // y down onto rows bottom up (the surface's), or top down
      u_matrix: [a, b, 0, c, d, 0, tx, ty, 1],
      u_grid: [...(grid?.origin ?? [0, 0]), grid?.size ?? 0], // a side of 0: no snapping
      u_tint: options.tint ?? [1, 1, 1, 1],
      u_textureSize: [texture.width, texture.height],
      u_textureResolution: texture.resolution, // the frames are in its pixels: a quad is its frame over this, in scene pixels
      u_sharp: texture.scaleMode === 'sharp' ? 1 : 0,
    })
    gl.uniform1i(program.uniforms.get('u_texture')!.location, 0)
    gl.uniform1i(program.uniforms.get('u_frames')!.location, 1)
    gl.activeTexture(gl.TEXTURE0)
    current(gpu, texture) // made again, if it must be, in its own unit
    gl.bindTexture(gl.TEXTURE_2D, texture.handle)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, particles.frames)
    gl.activeTexture(gl.TEXTURE0)
  }
  {
    // the draw call: four corners per particle, under the blend and stencil asked for, then back to the plain state
    useBlend(gl, options.blend)
    useStencil(gl, options.stencil)
    gl.bindVertexArray(particles.vertexArray)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
    gl.bindVertexArray(null)
    resetState(gl)
  }
}

/**
 * The corner is `gl_VertexID` (a strip: top-left, top-right, bottom-left,
 * bottom-right); the rest is one particle's columns, as the CPU worked
 * it out before: the frame's size scaled, around the anchor, turned,
 * placed, then through the matrix and the grid, as the batch's.
 */
const VERTEX = `#version 300 es
uniform vec2 u_resolution;
uniform float u_ySign;
uniform mat3 u_matrix;
uniform vec3 u_grid;
uniform vec4 u_tint;
uniform vec2 u_textureSize;
uniform float u_textureResolution;
uniform highp sampler2D u_frames;
in float a_x;
in float a_y;
in float a_rotation;
in float a_scaleX;
in float a_scaleY;
in float a_anchorX;
in float a_anchorY;
in uint a_tint;
in float a_alpha;
in uint a_frame;
out highp vec2 v_uv;
out vec4 v_tint;
vec2 snapped(vec2 position) {
  if (u_grid.z == 0.0) return position;
  return floor((position - u_grid.xy) / u_grid.z + 0.5) * u_grid.z + u_grid.xy;
}
void main() {
  if (a_alpha <= 0.0) { gl_Position = vec4(0.0, 0.0, 0.0, 1.0); return; } // all four corners on one point: nothing drawn
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec4 frame = texelFetch(u_frames, ivec2(int(a_frame), 0), 0);
  vec2 local = (corner - vec2(a_anchorX, a_anchorY)) * frame.zw / u_textureResolution * vec2(a_scaleX, a_scaleY);
  float c = cos(a_rotation);
  float s = sin(a_rotation);
  vec2 placed = vec2(a_x + local.x * c - local.y * s, a_y + local.x * s + local.y * c);
  vec2 clip = snapped((u_matrix * vec3(placed, 1.0)).xy) / u_resolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, clip.y * u_ySign, 0.0, 1.0);
  v_uv = (frame.xy + corner * frame.zw) / u_textureSize;
  vec3 rgb = vec3(uvec3(a_tint >> 16, a_tint >> 8, a_tint) & 255u) / 255.0;
  v_tint = vec4(rgb * a_alpha, a_alpha) * u_tint;
}`

/** The texture times the tint; a `sharp` texture read where sharp-bilinear says, as the batch reads it. */
const FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D u_texture;
uniform bool u_sharp;
in highp vec2 v_uv;
in vec4 v_tint;
out vec4 color;
${SHARP_UV}
void main() {
  highp vec2 uvPerPixel = fwidth(v_uv); // before the branch: see SHARP_UV
  highp vec2 uv = u_sharp ? sharpUv(v_uv, vec2(textureSize(u_texture, 0)), uvPerPixel) : v_uv;
  color = texture(u_texture, uv) * v_tint;
}`
