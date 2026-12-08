import { current, keep, type Cable } from './cable'
import type { Color } from './clear'
import {
  checkedDash,
  fragmentHeader,
  free,
  room,
  roomFor,
  seal,
  slotOf,
  UNITS,
  whitePixel,
  type Batch,
  type Recorded,
  type Recording,
  type StrokeDash,
  type TrianglesOptions,
} from './batch'
import { program } from './program'
import type { Texture } from './texture'

/**
 * One fill or stroke of a smooth shape, as `recordSmooth` takes it: its
 * points as joints (Pixi's SmoothGraphics geometry), worked out on the
 * GPU where they land, each edge with about one pixel of coverage.
 */
export interface SmoothShape {
  /**
   * Nine numbers a vertex: the previous point, the segment's two points
   * and the next point (x, y each, in the shape's own pixels; a fill's
   * edge vertex has its outward bisector as the "next"), then the joint
   * (Pixi's `16 × joint type + vertex number`).
   */
  readonly vertices: readonly number[]
  /** One number a vertex: how far along its run (in the shape's own pixels) its segment starts, as Pixi's packer counts it. What dashes are measured by; 0s when there are none. */
  readonly travel: readonly number[]
  /** Every three indices one triangle, from 0 at this shape's first vertex. */
  readonly indices: readonly number[]
  /**
   * Dashes `dash` long, `gap` apart along each run, worked out where each
   * pixel lands with the same one pixel of coverage at their ends (Pixi's
   * DashLineShader): in the shape's own pixels, scaled with it, or in
   * target pixels with `pixelLine`. `null`: a solid line, or a fill.
   */
  readonly dash: { readonly dash: number; readonly gap: number } | null
  /** A stroke's width: in the shape's own pixels, or, with `pixelLine`, in target pixels. 0 for a fill. */
  readonly width: number
  /** The width stays in target pixels whatever the matrix: a stroke as Pixi's `pixelLine` (a fill's edges are always so). */
  readonly pixelLine: boolean
  /** A miter longer than this many half-widths becomes a bevel. */
  readonly miterLimit: number
  /** Premultiplied, as every colour. */
  readonly tint: Color
  /** What it reads where it lands (white when `null`), as `addTriangles` reads one. */
  readonly texture: Texture | null
  /** `[a, b, c, d, tx, ty]`: where a point of the shape's own pixels reads the texture (u = a·x + c·y + tx, v = b·x + d·y + ty). */
  readonly uv: readonly [number, number, number, number, number, number]
  readonly gradient?: TrianglesOptions['gradient']
}

/** Numbers per vertex as the GPU reads them: the nine of the joint, then width, scale mode, miter limit, tint (4), texture and the uv's two rows (3 each). */
const FLOATS = 23
/** With dashes, three more: how far along, and the dash and gap. */
const DASHED_FLOATS = 26

/**
 * Whether a smooth batch or recording draws dashes: with them, each
 * vertex carries three numbers more and its pixels work dashes out;
 * without, a stroke with dashes (or `dash` given) throws. Solid by
 * default: dashes cost about a tenth more per shape, so only what has
 * them pays (as Pixi's DashLineShader is a shader of its own).
 */
export interface SmoothOptions {
  readonly dashes?: boolean
  readonly signal?: AbortSignal
}

/** Where a shape's points go and the tint over them, as `addSmooth` takes them: no change and white by default. */
export interface SmoothPlace {
  /** `[a, b, c, d, tx, ty]`: a point (x, y) of the shape lands at (a·x + c·y + tx, b·x + d·y + ty). */
  readonly matrix?: readonly [number, number, number, number, number, number]
  /** Multiplies every shape's tint, premultiplied as every colour. */
  readonly tint?: Color
  /** Every stroke's dashes instead of its own (a fill keeps none): what changes them every frame without building a shape again. Its own by default. */
  readonly dash?: StrokeDash
}

/**
 * Shapes recorded once, on the GPU, with smooth edges: Pixi's
 * SmoothGraphics. Each point of a fill or stroke is a joint the vertex
 * shader places where it lands, under `replay`'s matrix, and the
 * fragment shader keeps each pixel as much as the shape covers it, so
 * the edges are smooth without multisampling: in a framebuffer that has
 * none, at any size. The result is a sealed recording, drawn with
 * `replay` as a recording of triangles is (its tint, blend, stencil and
 * target); its draw calls start another past 16 textures. Freed with
 * `signal`, or with the context; after a lost context comes back,
 * `replay` throws, and it is recorded again.
 *
 *   const badge = recordSmooth(gpu, shapes, { signal })
 *   replay(gpu, badge, { matrix: [2, 0, 0, 2, x, y] }) // every frame
 */
export function recordSmooth(
  gpu: Cable,
  shapes: readonly SmoothShape[],
  options: SmoothOptions = {},
): Recording {
  const made = smoothRecording(gpu, options)
  addSmooth(made, shapes)
  seal(made)
  return made
}

/**
 * An empty recording of smooth shapes, as `recording` is of triangles:
 * `addSmooth` writes into it (each shape where its `matrix` puts it),
 * `seal` copies it to the GPU, `replay` draws it. What a render group
 * records its smooth leaves into, each moved into the group's space.
 */
export function smoothRecording(
  gpu: Cable,
  options: SmoothOptions = {},
): Recording {
  const dashes = options.dashes ?? false
  const { program: shader, white } = smoothParts(gpu, dashes)
  const recorded: Recorded = {
    start: { indices: 0, vertices: 0 },
    draws: [],
    sealed: false,
    bytes: { vertices: 0, indices: 0 },
    rerecorded: false,
  }
  const floats = dashes ? DASHED_FLOATS : FLOATS
  const parts = buffers(gpu, shader.attributes, 0, floats) // empty: `seal` fills them
  const sizes = { capacity: RECORDED_QUADS, vertices: 256, indices: 512 } // to start with: they double as they fill
  const made = room(gpu, shader, white, parts, sizes, recorded, floats)
  keep(gpu, made, {
    remake: () => {
      throw staleSmooth()
    },
    free: () => free(gpu.gl, made),
    signal: options.signal,
  })
  return made as Recording
}

/**
 * Room for many small smooth shapes moved on the CPU and drawn in one
 * call, as `batch` is for quads: `addSmooth` writes each where its
 * matrix puts it, `flush` draws them and empties it. For shapes that
 * change place every frame and are too small to be worth a draw call
 * each; a large one is better recorded once (`recordSmooth`) and
 * replayed. Room for `capacity` quads' worth of vertices (4 each) and
 * indices (6 each); made again on its first use after a lost context
 * comes back, freed with `signal` or the context.
 *
 *   const smooth = smoothBatch(gpu, { capacity: 10_000, signal })
 *   addSmooth(smooth, shapes, { matrix, tint })
 *   flush(smooth)
 */
export function smoothBatch(
  gpu: Cable,
  options: SmoothOptions & { readonly capacity: number },
): Batch {
  const dashes = options.dashes ?? false
  const { program: shader, white } = smoothParts(gpu, dashes)
  const { capacity } = options
  const floats = dashes ? DASHED_FLOATS : FLOATS
  const parts = () => buffers(gpu, shader.attributes, capacity, floats)
  const sizes = { capacity, vertices: capacity * 4, indices: capacity * 6 }
  const made = room(gpu, shader, white, parts(), sizes, null, floats)
  keep(gpu, made, {
    remake: () => Object.assign(made, parts()),
    free: () => free(gpu.gl, made),
    signal: options.signal,
  })
  return made
}

/**
 * Adds smooth shapes to a smooth batch or recording, each moved by
 * `matrix` and its tint multiplied by `tint` on the way in: the joints'
 * points, a fill edge's bisector (turned, its length kept), a stroke's
 * width (scaled as the GPU scales it, unless `pixelLine`) and where its
 * paint is read. A batch draws what it holds first when they don't fit;
 * one shape larger than the whole batch throws (record it instead), and
 * so does a stroke with dashes, or `dash`, in one made without `dashes`.
 */
export function addSmooth(
  target: Batch,
  shapes: readonly SmoothShape[],
  place: SmoothPlace = {},
): void {
  const floats = target.floats
  if (floats !== FLOATS && floats !== DASHED_FLOATS)
    throw new Error(
      'cable: addSmooth: this batch holds quads and triangles; smooth shapes go into a smoothBatch or a smoothRecording',
    )
  const dashed = floats === DASHED_FLOATS
  const [a, b, c, d, tx, ty] = place.matrix ?? IDENTITY
  const tint = place.tint ?? WHITE
  const over = place.dash ? checkedDash(place.dash, 'addSmooth') : null
  if (over && !dashed) throw undashed()
  {
    // the matrix's inverse, for where a landed point reads its paint; none when it is flat (the GPU reads the paint's corner then too)
    const det = a * d - b * c
    inverse[0] = det === 0 ? 0 : d / det
    inverse[1] = det === 0 ? 0 : -b / det
    inverse[2] = det === 0 ? 0 : -c / det
    inverse[3] = det === 0 ? 0 : a / det
    inverse[4] = det === 0 ? 0 : (c * ty - d * tx) / det
    inverse[5] = det === 0 ? 0 : (b * tx - a * ty) / det
  }
  const widthScale = Math.sqrt(((a + c) ** 2 + (b + d) ** 2) * 0.5) // the vertex shader's getScale, so a width moved here is the one it would have made
  const [ia, ib, ic, id, itx, ity] = inverse
  for (const shape of shapes) {
    checked(shape)
    if (shape.dash && !dashed) throw undashed()
    const count = shape.vertices.length / 9
    if (target.recorded === null && count > target.capacity * 4)
      throw new Error(
        `cable: addSmooth: a shape of ${count} vertices is larger than this batch (${target.capacity * 4}); record it with recordSmooth instead`,
      )
    roomFor(target, count, shape.indices.length)
    const slot = slotOf(
      target,
      shape.texture ?? target.white,
      shape.gradient ?? null,
    ) // a full set of units draws (or, recording, cuts a draw call) first
    const base = target.vertices
    const width = shape.pixelLine ? shape.width : shape.width * widthScale
    const scaleMode = shape.pixelLine ? 0 : 1
    const red = shape.tint[0] * tint[0]
    const green = shape.tint[1] * tint[1]
    const blue = shape.tint[2] * tint[2]
    const alpha = shape.tint[3] * tint[3]
    const miterLimit = shape.miterLimit
    const [ua, ub, uc, ud, utx, uty] = shape.uv
    // how far along, and the dashes, in target pixels once the GPU's matrix has scaled them (a batch's has none: scaled here); a pixel line's dashes are already
    const along = shape.travel
    const stroked = shape.width > 0
    const own = shape.pixelLine ? 1 : widthScale // a shape's own pixel line dashes are in target pixels already
    const given = shape.pixelLine ? (over?.resolution ?? 1) : widthScale
    const dashes = over && stroked ? over : shape.dash
    const dashScale = over && stroked ? given : own
    const dash = dashes ? dashes.dash * dashScale : -1 // below 0: solid
    const gap = dashes ? dashes.gap * dashScale : 0
    // where a landed point reads its paint: the shape's uv after the inverse
    const uA = ua * ia + uc * ib
    const uC = ua * ic + uc * id
    const uT = ua * itx + uc * ity + utx
    const vA = ub * ia + ud * ib
    const vC = ub * ic + ud * id
    const vT = ub * itx + ud * ity + uty
    const v = shape.vertices
    const o = target.data
    for (let i = 0; i < count; i++) {
      const k = i * 9
      const w = (base + i) * floats
      const joint = v[k + 8]!
      // the four points, moved; a fill edge's "next" is its bisector, a direction: turned, its length kept, as the shader does
      for (let p = 0; p < 6; p += 2) {
        const x = v[k + p]!
        const y = v[k + p + 1]!
        o[w + p] = a * x + c * y + tx
        o[w + p + 1] = b * x + d * y + ty
      }
      const nx = v[k + 6]!
      const ny = v[k + 7]!
      if (fillExpand(joint)) {
        let mx = a * nx + c * ny
        let my = b * nx + d * ny
        const length = Math.sqrt(nx * nx + ny * ny)
        const turned = Math.sqrt(mx * mx + my * my)
        if (length > 0.01 && turned > 0) {
          mx = (mx / turned) * length
          my = (my / turned) * length
        }
        o[w + 6] = mx
        o[w + 7] = my
      } else {
        o[w + 6] = a * nx + c * ny + tx
        o[w + 7] = b * nx + d * ny + ty
      }
      o[w + 8] = joint
      o[w + 9] = width
      o[w + 10] = scaleMode
      o[w + 11] = miterLimit
      o[w + 12] = red
      o[w + 13] = green
      o[w + 14] = blue
      o[w + 15] = alpha
      o[w + 16] = slot
      o[w + 17] = uA
      o[w + 18] = uC
      o[w + 19] = uT
      o[w + 20] = vA
      o[w + 21] = vC
      o[w + 22] = vT
      if (dashed) {
        o[w + 23] = along[i]! * widthScale
        o[w + 24] = dash
        o[w + 25] = gap
      }
    }
    const at = target.indices
    const indices = shape.indices
    for (let i = 0; i < indices.length; i++)
      target.indexData[at + i] = base + indices[i]!
    target.vertices += count
    target.indices += indices.length
  }
}

const IDENTITY = [1, 0, 0, 1, 0, 0] as const
const WHITE: Color = [1, 1, 1, 1]
/** The matrix's inverse, written in place per call: no array per call. */
const inverse = [1, 0, 0, 1, 0, 0]

/** Whether a joint is a fill edge's fringe, whose "next" is a direction: decoded as the vertex shader does. */
function fillExpand(joint: number): boolean {
  let type = Math.floor(joint / 16)
  type -= Math.floor(type / 32) * 32
  return type >= 24 && type < 31.5
}

const undashed = () =>
  new Error(
    'cable: addSmooth: a stroke with dashes goes into a smooth batch or recording made with { dashes: true }',
  )

/** The program and white pixel all of this gpu's smooth batches and recordings share, with or without dashes: made on the first, freed with it, made again after a lost context as all cable keeps. */
function smoothParts(gpu: Cable, dashes: boolean) {
  const kept = gpu.kept
  const key = dashes ? 'dashedSmoothRecordingParts' : 'smoothRecordingParts'
  const define = dashes ? '#define DASHES\n' : '' // the dashes' lines of both shaders are kept between #ifdef DASHES and #endif
  kept[key] ??= {
    program: program(gpu, {
      vertex: VERTEX.replace('#version 300 es\n', `#version 300 es\n${define}`),
      fragment: fragmentHeader(UNITS) + define + FRAGMENT_MAIN,
    }),
    white: whitePixel(gpu),
  }
  const parts = kept[key]
  current(gpu, parts.program) // made again first if the context came back since: made while it was gone, it knew none of its attributes
  return parts
}

/** One draw call's room in a smooth recording, as a recording's (`RECORDED_QUADS` in batch). */
const RECORDED_QUADS = 16_384

function checked(shape: SmoothShape): void {
  if (shape.vertices.length % 9 !== 0)
    throw new Error(
      `cable: addSmooth got ${shape.vertices.length} vertex numbers; a smooth shape's vertices come nine by nine`,
    )
  if (shape.indices.length % 3 !== 0)
    throw new Error(
      `cable: addSmooth got ${shape.indices.length} indices; triangles come three by three`,
    )
  const count = shape.vertices.length / 9
  if (shape.travel.length !== count)
    throw new Error(
      `cable: addSmooth got ${shape.travel.length} travel numbers for ${count} vertices; one a vertex`,
    )
  if (shape.dash) {
    const { dash, gap } = shape.dash
    if (!(dash >= 0 && gap >= 0 && Number.isFinite(dash + gap)))
      throw new Error(
        `cable: addSmooth got dash ${dash} and gap ${gap}; both are 0 or more`,
      )
  }
  for (const index of shape.indices)
    if (!(index >= 0 && index < count && Number.isInteger(index)))
      throw new Error(
        `cable: addSmooth got index ${index} for a shape of ${count} vertices`,
      )
}

const staleSmooth = () =>
  new Error(
    'cable: this smooth recording was made before the context was lost, and it keeps no copy to make again; record it again',
  )

/** The vertex array, with each attribute's place in a vertex, and its two buffers: empty for a recording (`seal` fills them), room for `capacity` quads' worth for a batch, rewritten on each flush. */
function buffers(
  gpu: Cable,
  attributes: ReadonlyMap<string, number>,
  capacity: number,
  floats: number,
) {
  const { gl } = gpu
  const vertexArray = gl.createVertexArray()!
  gl.bindVertexArray(vertexArray)
  const vertexBuffer = gl.createBuffer()!
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer)
  if (capacity > 0)
    gl.bufferData(gl.ARRAY_BUFFER, capacity * 4 * floats * 4, gl.DYNAMIC_DRAW)
  for (const [name, size, offset] of LAYOUT) {
    const location = attributes.get(name)
    if (location === undefined) continue // one the shader leaves unread (the dashes', without them) is left out of the program
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(
      location,
      size,
      gl.FLOAT,
      false,
      floats * 4,
      offset * 4,
    )
  }
  const indexBuffer = gl.createBuffer()!
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
  if (capacity > 0)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, capacity * 6 * 4, gl.DYNAMIC_DRAW)
  gl.bindVertexArray(null)
  return { vertexArray, vertexBuffer, indexBuffer }
}

const LAYOUT: [name: string, size: number, offset: number][] = [
  ['a_prev', 2, 0],
  ['a_point1', 2, 2],
  ['a_point2', 2, 4],
  ['a_next', 2, 6],
  ['a_joint', 1, 8],
  ['a_width', 1, 9],
  ['a_scaleMode', 1, 10],
  ['a_miterLimit', 1, 11],
  ['a_tint', 4, 12],
  ['a_texture', 1, 16],
  ['a_uvU', 3, 17],
  ['a_uvV', 3, 20],
  ['a_travel', 1, 23],
  ['a_dash', 2, 24],
]

/**
 * Pixi v8.23's smooth graphics vertex shader (graphics-smooth,
 * smoothShaderSource), in cable's terms: `u_matrix` takes a point to
 * target pixels, so the edges' one pixel of coverage is one target
 * pixel (Pixi's `resolution` is 1 here), and a width scales with the
 * matrix (`a_scaleMode` 1) or stays in target pixels (0). The stroke
 * is centred on its path (Pixi's alignment 0.5); its miter limit is the
 * stroke's own. The uv is worked out from where the vertex lands, back
 * in the shape's own pixels, as Pixi's textured smooth graphics.
 */
const VERTEX = `#version 300 es
precision highp float;
const float FILL = 1.0;
const float BEVEL = 4.0;
const float MITER = 8.0;
const float ROUND = 12.0;
const float JOINT_CAP_BUTT = 16.0;
const float JOINT_CAP_SQUARE = 18.0;
const float JOINT_CAP_ROUND = 20.0;
const float FILL_EXPAND = 24.0;
const float CAP_BUTT = 1.0;
const float CAP_SQUARE = 2.0;
const float CAP_ROUND = 3.0;
uniform vec2 u_resolution;
uniform mat3 u_matrix;
uniform vec4 u_tint;
uniform float u_ySign;
#ifdef DASHES
uniform vec4 u_dash; // replay's dashes for every stroke: on (x), dash, gap, a pixel line's resolution
#endif
in vec2 a_prev;
in vec2 a_point1;
in vec2 a_point2;
in vec2 a_next;
in float a_joint;
in float a_width;
in float a_scaleMode;
in float a_miterLimit;
in vec4 a_tint;
in float a_texture;
in vec3 a_uvU;
in vec3 a_uvV;
#ifdef DASHES
in float a_travel;
in vec2 a_dash;
#endif
out highp vec4 v_line1;
out highp vec4 v_line2;
out highp vec4 v_arc;
out highp float v_type;
out highp vec2 v_uv;
out vec4 v_tint;
flat out int v_texture;
#ifdef DASHES
out highp vec2 v_travel;
flat out highp vec2 v_dash;
#endif

vec2 doBisect(vec2 norm, float len, vec2 norm2, float len2, float dy, float inner) {
  vec2 bisect = (norm + norm2) / 2.0;
  bisect /= dot(norm, bisect);
  if (inner > 0.5) {
    if (len < len2) {
      if (abs(dy * (bisect.x * norm.y - bisect.y * norm.x)) > len) return dy * norm;
    } else {
      if (abs(dy * (bisect.x * norm2.y - bisect.y * norm2.x)) > len2) return dy * norm;
    }
  }
  return dy * bisect;
}

float getScale(mat3 m, float scaleMode) {
  if (scaleMode > 0.5) {
    vec2 d = (m * vec3(1.0, 1.0, 0.0)).xy;
    return sqrt(dot(d, d) * 0.5);
  }
  return 1.0;
}

void main() {
  mat3 worldMatrix = u_matrix;
  vec2 pointA = (worldMatrix * vec3(a_point1, 1.0)).xy;
  vec2 pointB = (worldMatrix * vec3(a_point2, 1.0)).xy;
  vec2 xBasis = pointB - pointA;
  float len = length(xBasis);
  vec2 forward = xBasis / len;
  vec2 norm = vec2(forward.y, -forward.x);

  float type = floor(a_joint / 16.0);
  float vertexNum = a_joint - type * 16.0;
  float dx = 0.0, dy = 1.0;
  float capType = floor(type / 32.0);
  type -= capType * 32.0;

  float lineWidth = a_width * getScale(worldMatrix, a_scaleMode) * 0.5;
  float lineAlignment = 0.0;
  float resolution = 1.0;
  float expand = 1.0;

  vec2 pos;
  if (capType == CAP_ROUND) {
    vertexNum += 4.0;
    type = JOINT_CAP_ROUND;
    capType = 0.0;
    lineAlignment = -lineAlignment;
  }

  v_line1 = vec4(0.0, 10.0, 1.0, 0.0);
  v_line2 = vec4(0.0, 10.0, 1.0, 0.0);
  v_arc = vec4(0.0);
#ifdef DASHES
  v_travel = vec2(0.0);
#endif
  if (type == FILL) {
    pos = pointA;
    v_type = 0.0;
    v_line2 = vec4(-2.0, -2.0, -2.0, 0.0);
  } else if (type >= FILL_EXPAND && type < FILL_EXPAND + 7.5) {
    float flags = type - FILL_EXPAND;
    float flag3 = floor(flags / 4.0);
    float flag2 = floor((flags - flag3 * 4.0) / 2.0);
    float flag1 = flags - flag3 * 4.0 - flag2 * 2.0;
    vec2 prev = (worldMatrix * vec3(a_prev, 1.0)).xy;
    if (vertexNum < 0.5) pos = prev;
    else if (vertexNum < 1.5) pos = pointA;
    else pos = pointB;
    float len2 = length(a_next);
    vec2 bisect = (worldMatrix * vec3(a_next, 0.0)).xy;
    if (len2 > 0.01) bisect = normalize(bisect) * len2;
    vec2 n1 = normalize(vec2(pointA.y - prev.y, -(pointA.x - prev.x)));
    vec2 n2 = normalize(vec2(pointB.y - pointA.y, -(pointB.x - pointA.x)));
    vec2 n3 = normalize(vec2(prev.y - pointB.y, -(prev.x - pointB.x)));
    if (n1.x * n2.y - n1.y * n2.x < 0.0) {
      n1 = -n1;
      n2 = -n2;
      n3 = -n3;
    }
    pos += bisect * expand;
    v_line1 = vec4(16.0, 16.0, 16.0, -1.0);
    if (flag1 > 0.5) v_line1.x = -dot(pos - prev, n1);
    if (flag2 > 0.5) v_line1.y = -dot(pos - pointA, n2);
    if (flag3 > 0.5) v_line1.z = -dot(pos - pointB, n3);
    v_line1.xyz *= resolution;
    v_type = 2.0;
  } else if (type >= BEVEL) {
    float dy = lineWidth + expand;
    float shift = lineWidth * lineAlignment;
    float inner = 0.0;
    if (vertexNum >= 1.5) {
      dy = -dy;
      inner = 1.0;
    }
    vec2 base, next, xBasis2, bisect;
    float flag = 0.0;
    float side2 = 1.0;
    if (vertexNum < 0.5 || vertexNum > 2.5 && vertexNum < 3.5) {
      next = (worldMatrix * vec3(a_prev, 1.0)).xy;
      base = pointA;
      flag = type - floor(type / 2.0) * 2.0;
      side2 = -1.0;
    } else {
      next = (worldMatrix * vec3(a_next, 1.0)).xy;
      base = pointB;
      if (type >= MITER && type < MITER + 3.5) flag = step(MITER + 1.5, type);
    }
    xBasis2 = next - base;
    float len2 = length(xBasis2);
    vec2 norm2 = vec2(xBasis2.y, -xBasis2.x) / len2;
    float D = norm.x * norm2.y - norm.y * norm2.x;
    if (D < 0.0) inner = 1.0 - inner;
    norm2 *= side2;
    float collinear = step(0.0, dot(norm, norm2));
    v_type = 0.0;
    float dy2 = -1000.0;
    if (abs(D) < 0.01 && collinear < 0.5) {
      if (type >= ROUND && type < ROUND + 1.5) type = JOINT_CAP_ROUND;
    }
    v_line1 = vec4(0.0, lineWidth, max(abs(norm.x), abs(norm.y)), min(abs(norm.x), abs(norm.y)));
    v_line2 = vec4(0.0, lineWidth, max(abs(norm2.x), abs(norm2.y)), min(abs(norm2.x), abs(norm2.y)));
    if (vertexNum < 3.5) {
      if (abs(D) < 0.01 && collinear < 0.5) {
        pos = (shift + dy) * norm;
      } else {
        if (flag < 0.5 && inner < 0.5) pos = (shift + dy) * norm;
        else pos = doBisect(norm, len, norm2, len2, shift + dy, inner);
      }
      v_line2.y = -1000.0;
      if (capType >= CAP_BUTT && capType < CAP_ROUND) {
        float extra = step(CAP_SQUARE, capType) * lineWidth;
        vec2 back = -forward;
        if (vertexNum < 0.5 || vertexNum > 2.5) {
          pos += back * (expand + extra);
          dy2 = expand;
        } else {
          dy2 = dot(pos + base - pointA, back) - extra;
        }
      }
      if (type >= JOINT_CAP_BUTT && type < JOINT_CAP_SQUARE + 0.5) {
        float extra = step(JOINT_CAP_SQUARE, type) * lineWidth;
        if (vertexNum < 0.5 || vertexNum > 2.5) {
          v_line2.y = dot(pos + base - pointB, forward) - extra;
        } else {
          pos += forward * (expand + extra);
          v_line2.y = expand;
          if (capType >= CAP_BUTT) dy2 -= expand + extra;
        }
      }
    } else if (type >= JOINT_CAP_ROUND && type < JOINT_CAP_ROUND + 1.5) {
      base += shift * norm;
      if (inner > 0.5) {
        dy = -dy;
        inner = 0.0;
      }
      vec2 d2 = abs(dy) * forward;
      if (vertexNum < 4.5) {
        dy = -dy;
        pos = dy * norm;
      } else if (vertexNum < 5.5) {
        pos = dy * norm;
      } else if (vertexNum < 6.5) {
        pos = dy * norm + d2;
        v_arc.x = abs(dy);
      } else {
        dy = -dy;
        pos = dy * norm + d2;
        v_arc.x = abs(dy);
      }
      v_line2 = vec4(0.0, lineWidth * 2.0 + 10.0, 1.0, 0.0);
      v_arc.y = dy;
      v_arc.z = 0.0;
      v_arc.w = lineWidth;
      v_type = 3.0;
    } else if (abs(D) < 0.01 && collinear < 0.5) {
      pos = dy * norm;
    } else {
      if (inner > 0.5) {
        dy = -dy;
        inner = 0.0;
      }
      float side = sign(dy);
      vec2 norm3 = normalize(norm + norm2);
      if (type >= MITER && type < MITER + 3.5) {
        vec2 farVertex = doBisect(norm, len, norm2, len2, shift + dy, 0.0);
        if (length(farVertex) > abs(shift + dy) * a_miterLimit) type = BEVEL;
      }
      if (vertexNum < 4.5) {
        pos = doBisect(norm, len, norm2, len2, shift - dy, 1.0);
      } else if (vertexNum < 5.5) {
        pos = (shift + dy) * norm;
      } else if (vertexNum > 7.5) {
        pos = (shift + dy) * norm2;
      } else {
        if (type >= ROUND && type < ROUND + 1.5) {
          pos = doBisect(norm, len, norm2, len2, shift + dy, 0.0);
          float d2 = abs(shift + dy);
          if (length(pos) > abs(shift + dy) * 1.5) {
            if (vertexNum < 6.5) {
              pos.x = (shift + dy) * norm.x - d2 * norm.y;
              pos.y = (shift + dy) * norm.y + d2 * norm.x;
            } else {
              pos.x = (shift + dy) * norm2.x + d2 * norm2.y;
              pos.y = (shift + dy) * norm2.y - d2 * norm2.x;
            }
          }
        } else if (type >= MITER && type < MITER + 3.5) {
          pos = doBisect(norm, len, norm2, len2, shift + dy, 0.0);
        } else if (type >= BEVEL && type < BEVEL + 1.5) {
          float d2 = side / resolution;
          if (vertexNum < 6.5) pos = (shift + dy) * norm + d2 * norm3;
          else pos = (shift + dy) * norm2 + d2 * norm3;
        }
      }
      if (type >= ROUND && type < ROUND + 1.5) {
        v_arc.x = side * dot(pos, norm3);
        v_arc.y = pos.x * norm3.y - pos.y * norm3.x;
        v_arc.z = dot(norm, norm3) * (lineWidth + side * shift);
        v_arc.w = lineWidth + side * shift;
        v_type = 3.0;
      } else if (type >= MITER && type < MITER + 3.5) {
        v_type = 1.0;
      } else if (type >= BEVEL && type < BEVEL + 1.5) {
        v_type = 4.0;
        v_arc.z = dot(norm, norm3) * (lineWidth + side * shift) - side * dot(pos, norm3);
      }
      dy = side * (dot(pos, norm) - shift);
      dy2 = side * (dot(pos, norm2) - shift);
    }
    pos += base;
    v_line1.xy = vec2(dy, v_line1.y) * resolution;
    v_line2.xy = vec2(dy2, v_line2.y) * resolution;
    v_arc = v_arc * resolution;
    // how far along the run this pixel is, in target pixels, and what the dashes are multiplied by: Pixi's vTravel; along is always scaled to the target, a pixel line's dashes are in it already
#ifdef DASHES
    float along = getScale(worldMatrix, 1.0);
    v_travel = vec2(a_travel * along + dot(pos - pointA, forward), a_scaleMode > 0.5 ? along : 1.0);
#endif
  }
  // replay's dashes over a stroke's own, sized as addSmooth sizes them: a pixel line's from screen to target pixels, the rest scaled with v_travel
#ifdef DASHES
  v_dash = u_dash.x > 0.5 && a_width > 0.0
    ? u_dash.yz * (a_scaleMode > 0.5 ? 1.0 : u_dash.w)
    : a_dash;
#endif

  // where the vertex landed, back in the shape's own pixels: what its paint is placed by
  vec2 rel = pos - worldMatrix[2].xy;
  float det = worldMatrix[0][0] * worldMatrix[1][1] - worldMatrix[1][0] * worldMatrix[0][1];
  vec3 local = det == 0.0 ? vec3(0.0, 0.0, 1.0) : vec3(
    (worldMatrix[1][1] * rel.x - worldMatrix[1][0] * rel.y) / det,
    (worldMatrix[0][0] * rel.y - worldMatrix[0][1] * rel.x) / det,
    1.0);
  v_uv = vec2(dot(a_uvU, local), dot(a_uvV, local));

  vec2 clip = pos / u_resolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, clip.y * u_ySign, 0.0, 1.0);
  v_tint = a_tint * u_tint;
  v_texture = int(a_texture + 0.5);
}`

/** Pixi v8.23's smooth graphics coverage (smoothShaderSource's alpha block), then the paint as a batch reads it. */
const FRAGMENT_MAIN = `in highp vec4 v_line1;
in highp vec4 v_line2;
in highp vec4 v_arc;
in highp float v_type;
#ifdef DASHES
in highp vec2 v_travel;
flat in highp vec2 v_dash;
#endif
highp float pixelLine(highp float x) { return clamp(x + 0.5, 0.0, 1.0); }
void main() {
  highp float alpha = 1.0;
  if (v_type < 0.5) {
    highp float left = pixelLine(-v_line1.y - v_line1.x);
    highp float right = pixelLine(v_line1.y - v_line1.x);
    highp float near = v_line2.x - 0.5;
    highp float far = min(v_line2.x + 0.5, 0.0);
    highp float top = v_line2.y - 0.5;
    highp float bottom = min(v_line2.y + 0.5, 0.0);
    alpha = (right - left) * max(bottom - top, 0.0) * max(far - near, 0.0);
  } else if (v_type < 1.5) {
    highp float a1 = pixelLine(-v_line1.y - v_line1.x);
    highp float a2 = pixelLine(v_line1.y - v_line1.x);
    highp float b1 = pixelLine(-v_line2.y - v_line2.x);
    highp float b2 = pixelLine(v_line2.y - v_line2.x);
    alpha = a2 * b2 - a1 * b1;
  } else if (v_type < 2.5) {
    alpha *= max(min(v_line1.x + 0.5, 1.0), 0.0);
    alpha *= max(min(v_line1.y + 0.5, 1.0), 0.0);
    alpha *= max(min(v_line1.z + 0.5, 1.0), 0.0);
  } else if (v_type < 3.5) {
    highp float a1 = pixelLine(-v_line1.y - v_line1.x);
    highp float a2 = pixelLine(v_line1.y - v_line1.x);
    highp float b1 = pixelLine(-v_line2.y - v_line2.x);
    highp float b2 = pixelLine(v_line2.y - v_line2.x);
    highp float alphaMiter = a2 * b2 - a1 * b1;
    highp float alphaPlane = clamp(v_arc.z - v_arc.x + 0.5, 0.0, 1.0);
    highp float d = length(v_arc.xy);
    highp float circleHor = max(min(v_arc.w, d + 0.5) - max(-v_arc.w, d - 0.5), 0.0);
    highp float circleVert = min(v_arc.w * 2.0, 1.0);
    alpha = min(alphaMiter, max(circleHor * circleVert, alphaPlane));
  } else {
    highp float a1 = pixelLine(-v_line1.y - v_line1.x);
    highp float a2 = pixelLine(v_line1.y - v_line1.x);
    highp float b1 = pixelLine(-v_line2.y - v_line2.x);
    highp float b2 = pixelLine(v_line2.y - v_line2.x);
    alpha = a2 * b2 - a1 * b1;
    alpha *= clamp(v_arc.z + 0.5, 0.0, 1.0);
  }
#ifdef DASHES
  if (v_dash.x >= 0.0) {
    // Pixi's DashLineShader: each dash and gap a pixel of coverage at its ends
    highp float dd = v_dash.x * v_travel.y;
    if (dd > 0.0) {
      highp float gg = v_dash.y * v_travel.y;
      if (gg > 0.0) {
        highp float t = mod(v_travel.x, dd + gg);
        alpha *= mix(
          min(0.5 * dd + 0.5 - abs(t - 0.5 * dd), 1.0),
          max(abs(t - 0.5 * gg - dd) - 0.5 * gg + 0.5, 0.0),
          step(dd, t)
        );
      }
    } else {
      alpha = 0.0;
    }
  }
#endif
  color = sampleTexture(v_uv) * v_tint * alpha;
}
`
