import type { Cable } from './cable'
import type { Framebuffer } from './framebuffer'
import { programFor } from './pass'
import { projectionOf, render } from './render'
import { SHARP_UV } from './sharp'
import type { BlendMode, Stencil } from './state'
import type { Texture } from './texture'

/** Four points, `[x0, y0, … x3, y3]`. */
type FourPoints = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]

/** One tiling of a frame, as `renderTiling` draws it. */
export interface RenderTilingOptions {
  /** Its four corners in the target's pixels, y down: top-left, top-right, bottom-right, bottom-left. */
  readonly corners: FourPoints
  /** Where each corner falls in the pattern, `[u, v]` in tiles (1 is one whole tile), in the corners' order. */
  readonly tiles: FourPoints
  /**
   * `[a, b, c, d, tx, ty]`: from a point of one tile (0 to 1 across and
   * down: the picture upright and before trimming) to where the texture
   * holds it (0 to 1 of the texture). It turns, mirrors and moves: a
   * turned frame's picture lies on its side in its rectangle.
   */
  readonly map: readonly [number, number, number, number, number, number]
  /** `[left, top, right, bottom]` of a tile (0 to 1) the frame holds: outside it, a trimmed frame's see-through border, nothing is drawn. `[0, 0, 1, 1]` untrimmed. */
  readonly trim: readonly [number, number, number, number]
  /** `[left, top, right, bottom]` of the frame's rectangle in the texture, 0 to 1: reads stay half a texel inside it. */
  readonly frame: readonly [number, number, number, number]
  /** Premultiplied; white by default. */
  readonly tint?: readonly [number, number, number, number]
  /** A framebuffer to draw into; the surface when left out. */
  readonly target?: Framebuffer
  readonly blend?: BlendMode
  readonly stencil?: Stencil
}

/**
 * A frame of a texture repeated over a quad, in a draw call of its own:
 * the GPU's repeat (`wrap: 'repeat'`) repeats a whole texture only, so
 * each pixel finds its place in its tile (`fract`), maps it into the
 * frame's rectangle (`map`) and reads half a texel inside it, so the
 * frames packed around it never bleed in, as Pixi's tiling shader does
 * (`uMapCoord`, `uClampFrame`). The mip level comes from the pattern
 * before it is cut into tiles, so no seam shows where a tile starts
 * again. A `sharp` texture is read sharp-bilinear, as the batch reads it.
 *
 *   renderTiling(gpu, sheet, { corners, tiles, map, trim: [0, 0, 1, 1], frame })
 */
export function renderTiling(
  gpu: Cable,
  texture: Texture,
  options: RenderTilingOptions,
): void {
  const { corners: p, tiles: t, map: m } = options
  render(gpu, {
    program: programFor(gpu, { vertex: VERTEX, fragment: FRAGMENT }),
    attributes: {}, // the corners are uniforms, picked by gl_VertexID
    uniforms: {
      uProjectionMatrix: projectionOf(gpu, options.target),
      uCornersX: [p[0], p[2], p[4], p[6]],
      uCornersY: [p[1], p[3], p[5], p[7]],
      uTilesX: [t[0], t[2], t[4], t[6]],
      uTilesY: [t[1], t[3], t[5], t[7]],
      uMap: [m[0], m[1], 0, m[2], m[3], 0, m[4], m[5], 1],
      uTrim: options.trim,
      uFrame: options.frame,
      uTint: options.tint ?? [1, 1, 1, 1],
      uSharp: texture.scaleMode === 'sharp' ? 1 : 0,
    },
    samplers: { uTexture: texture },
    vertices: 4,
    primitive: 'triangle-strip',
    target: options.target,
    blend: options.blend,
    stencil: options.stencil,
  })
}

/**
 * Compiles now the shader `renderTiling` compiles on its first draw, and
 * draws nothing: compiling stalls the frame it lands in, so island's
 * `prepare` calls this on a loading screen, as `prepareFilters` for
 * filters. It is compiled once per context.
 *
 *   prepareTiling(gpu)
 */
export function prepareTiling(gpu: Cable): void {
  programFor(gpu, { vertex: VERTEX, fragment: FRAGMENT })
}

/** A strip: top-left, top-right, bottom-left, bottom-right; the corners come top-left first, clockwise. */
const VERTEX = `uniform mat3 uProjectionMatrix;
uniform vec4 uCornersX;
uniform vec4 uCornersY;
uniform vec4 uTilesX;
uniform vec4 uTilesY;
out vec2 vTile;
void main() {
  int corner = gl_VertexID == 2 ? 3 : gl_VertexID == 3 ? 2 : gl_VertexID;
  vec3 position = uProjectionMatrix * vec3(uCornersX[corner], uCornersY[corner], 1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
  vTile = vec2(uTilesX[corner], uTilesY[corner]);
}`

/**
 * Derivatives first, where every pixel runs: they are undefined after a
 * branch some pixels skip.
 */
const FRAGMENT = `uniform sampler2D uTexture;
uniform mat3 uMap;
uniform vec4 uTrim;
uniform vec4 uFrame;
uniform vec4 uTint;
uniform bool uSharp;
in vec2 vTile;
out vec4 finalColor;
${SHARP_UV}
void main() {
  highp vec2 pattern = (uMap * vec3(vTile, 1.0)).xy; // not cut into tiles: smooth, for the mip level
  highp vec2 alongX = dFdx(pattern);
  highp vec2 alongY = dFdy(pattern);
  highp vec2 uvPerPixel = fwidth(pattern);
  highp vec2 inTile = fract(vTile);
  if (any(lessThan(inTile, uTrim.xy)) || any(greaterThanEqual(inTile, uTrim.zw))) {
    finalColor = vec4(0.0); // a trimmed frame's see-through border
    return;
  }
  highp vec2 size = vec2(textureSize(uTexture, 0));
  highp vec2 inside = 0.5 / size;
  highp vec2 uv = clamp((uMap * vec3(inTile, 1.0)).xy, uFrame.xy + inside, uFrame.zw - inside);
  if (uSharp) uv = sharpUv(uv, size, uvPerPixel);
  finalColor = textureGrad(uTexture, uv, alongX, alongY) * uTint;
}`
