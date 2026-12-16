import type { Rect } from '../line/nodes'
import type { Cable } from './cable'
import { targetSize, type Framebuffer } from './framebuffer'
import { drawPass, type Size } from './pass'
import { SHARP_UV } from './sharp'
import type { Texture } from './texture'

/**
 * How an upscaled picture is read, as Unity's Pixel Perfect Camera names
 * it: `retroAA` is point sampling to the closest whole multiple, then
 * bilinear for the rest (sharp-bilinear); `point` is nearest.
 */
export type FilterMode = 'retroAA' | 'point'

export interface UpscaleOptions {
  readonly input: Texture
  /**
   * The part of `input` drawn, from its first row's corner: the top-left
   * of a lent framebuffer (its top row first, where island draws), the
   * bottom-left of one whose rows run bottom up.
   */
  readonly area: Size
  /** A framebuffer to draw into; the surface when left out. */
  readonly target?: Framebuffer
  /** Where `area` lands on the target, of any size: y down, in its pixels. */
  readonly rect: Rect
  readonly filterMode: FilterMode
}

/**
 * Draws `area` of `input` into `rect` of `target`, bigger or smaller,
 * read as `filterMode` says, over what the target holds (premultiplied,
 * as every draw). The last step of a pixel-perfect scene drawn small:
 * Unity's final blit.
 *
 *   upscale(gpu, { input: low.texture, area: { width: 320, height: 180 }, rect: { x: 0, y: 0, width: 1280, height: 720 }, filterMode: 'retroAA' })
 */
export function upscale(gpu: Cable, options: UpscaleOptions): void {
  const { x, y, width, height } = options.rect
  const fromBottom = targetSize(gpu, options.target).height - y - height
  // the rect from where the picture's first row goes, and which way its rows run there
  const inputTopFirst = !options.input.rowsBottomUp
  const targetTopFirst = !(options.target?.texture.rowsBottomUp ?? true) // the surface's rows run bottom up
  const top = targetTopFirst ? y : fromBottom + height // the rect's top row, among the target's rows
  const bottom = targetTopFirst ? y + height : fromBottom
  const rect = inputTopFirst
    ? [x, top, width, bottom - top] // the picture's top row onto the rect's
    : [x, bottom, width, top - bottom] // its bottom row onto the rect's
  drawPass(gpu, {
    vertex: VERTEX,
    fragment: FRAGMENTS[options.filterMode],
    input: options.input,
    target: options.target,
    area: options.area,
    uniforms: { uRect: rect },
  })
}

/** The pass's square stretched over `uRect` (x, y from the bottom, width, height; a negative height turns it over), reading the area. */
const VERTEX = `in vec2 aPosition;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
uniform vec4 uRect;
out vec2 vTextureCoord;
void main() {
  vec2 position = aPosition * uRect.zw + uRect.xy;
  gl_Position = vec4(position / uOutputTexture.xy * 2.0 - 1.0, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
}`

const HEAD = `in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
out vec4 finalColor;
`

/**
 * `point` reads the texel itself, whatever the texture's own sampling,
 * found from the pixel's own position: whole numbers multiplied before
 * dividing, so a pixel centre exactly on a texel edge always picks the
 * same side (an interpolated coordinate lands on either). `retroAA` reads
 * where sharp-bilinear says, never past the area.
 */
const FRAGMENTS: Record<FilterMode, string> = {
  point: `${HEAD}uniform vec4 uRect;
uniform vec4 uOutputFrame;
void main() {
  vec2 texel = floor((gl_FragCoord.xy - uRect.xy) * uOutputFrame.zw / uRect.zw);
  finalColor = texelFetch(uTexture, ivec2(texel), 0);
}`,
  retroAA: `${HEAD}${SHARP_UV}void main() {
  highp vec2 uv = sharpUv(vTextureCoord, uInputSize.xy, fwidth(vTextureCoord));
  finalColor = texture(uTexture, clamp(uv, uInputClamp.xy, uInputClamp.zw));
}`,
}
