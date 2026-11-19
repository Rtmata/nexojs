import { current, keep, stale, type Cable } from './cable'
import type { Color } from './clear'
import {
  cut,
  fragmentHeader,
  free,
  room,
  slotOf,
  UNITS,
  whitePixel,
  type Recorded,
  type Recording,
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
  /** Every three indices one triangle, from 0 at this shape's first vertex. */
  readonly indices: readonly number[]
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

/** Numbers per vertex as the GPU reads them: the nine of the joint, then width, scale mode, miter limit, tint (4), texture, and the uv's two rows (3 each). */
const FLOATS = 23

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
  options: { readonly signal?: AbortSignal } = {},
): Recording {
  // one program and white pixel for all of this gpu's smooth recordings, made on its first: freed with it, made again after a lost context as all cable keeps
  gpu.kept.smoothRecordingParts ??= {
    program: program(gpu, {
      vertex: VERTEX,
      fragment: fragmentHeader(UNITS) + FRAGMENT_MAIN,
    }),
    white: whitePixel(gpu),
  }
  const { program: shader, white } = gpu.kept.smoothRecordingParts
  current(gpu, shader) // made again first if the context came back since: made while it was gone, it knew none of its attributes
  const recorded: Recorded = {
    start: { indices: 0, vertices: 0 },
    draws: [],
    sealed: false,
  }
  const parts = buffers(gpu, shader.attributes)
  const sizes = { capacity: 0, vertices: 0, indices: 0 } // its numbers are gathered below and copied once: nothing is added to it as to a batch
  const made = room(gpu, shader, white, parts, sizes, recorded) as Recording
  keep(gpu, made, {
    remake: () => {
      throw staleSmooth()
    },
    free: () => free(gpu.gl, made),
    signal: options.signal,
  })
  {
    // every shape's vertices and indices into one run, each draw call holding up to 16 textures
    const data: number[] = []
    const indexData: number[] = []
    for (const shape of shapes) {
      checked(shape)
      const slot = slotOf(made, shape.texture ?? white, shape.gradient ?? null) // a full set of units cuts a draw call first
      const base = made.vertices
      const { vertices, width, pixelLine, miterLimit, tint, uv } = shape
      const [a, b, c, d, tx, ty] = uv
      for (let i = 0; i < vertices.length; i += 9) {
        for (let k = 0; k < 9; k++) data.push(vertices[i + k]!)
        data.push(width, pixelLine ? 0 : 1, miterLimit, ...tint, slot)
        data.push(a, c, tx, b, d, ty)
      }
      for (const index of shape.indices) indexData.push(base + index)
      made.vertices += vertices.length / 9
      made.indices += shape.indices.length
    }
    cut(made, recorded) // the last draw call
    if (stale(gpu, made)) throw staleSmooth()
    const { gl } = gpu
    gl.bindVertexArray(made.vertexArray)
    gl.bindBuffer(gl.ARRAY_BUFFER, made.vertexBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, made.indexBuffer)
    const indices = new Uint32Array(indexData)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
  }
  recorded.sealed = true
  return made
}

function checked(shape: SmoothShape): void {
  if (shape.vertices.length % 9 !== 0)
    throw new Error(
      `cable: recordSmooth got ${shape.vertices.length} vertex numbers; a smooth shape's vertices come nine by nine`,
    )
  if (shape.indices.length % 3 !== 0)
    throw new Error(
      `cable: recordSmooth got ${shape.indices.length} indices; triangles come three by three`,
    )
  const count = shape.vertices.length / 9
  for (const index of shape.indices)
    if (!(index >= 0 && index < count && Number.isInteger(index)))
      throw new Error(
        `cable: recordSmooth got index ${index} for a shape of ${count} vertices`,
      )
}

const staleSmooth = () =>
  new Error(
    'cable: this smooth recording was made before the context was lost, and it keeps no copy to make again; record it again',
  )

/** The vertex array, with each attribute's place in a vertex, and its two buffers, filled once. */
function buffers(gpu: Cable, attributes: ReadonlyMap<string, number>) {
  const { gl } = gpu
  const vertexArray = gl.createVertexArray()!
  gl.bindVertexArray(vertexArray)
  const vertexBuffer = gl.createBuffer()!
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer)
  for (const [name, size, offset] of LAYOUT) {
    const location = attributes.get(name)
    if (location === undefined) continue // one the shader leaves unread is left out of the program
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(
      location,
      size,
      gl.FLOAT,
      false,
      FLOATS * 4,
      offset * 4,
    )
  }
  const indexBuffer = gl.createBuffer()!
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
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
out highp vec4 v_line1;
out highp vec4 v_line2;
out highp vec4 v_arc;
out highp float v_type;
out highp vec2 v_uv;
out vec4 v_tint;
flat out int v_texture;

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
  }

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
  color = sampleTexture(v_uv) * v_tint * alpha;
}
`
