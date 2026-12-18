import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pointOf, shown } from './point'

/** What fills where a slice moved away from: nothing, the node as it was, the other side, the edge, or a mirror. */
export type GlitchFillMode =
  'transparent' | 'original' | 'loop' | 'clamp' | 'mirror'

/** Slices of the node pushed sideways, as pixi-filters' `GlitchFilter`: change any field whenever you like. */
export interface GlitchFilter extends Filter {
  /** How many slices, a whole number from 1 to 64: 5 by default. After changing it, call `refreshGlitch` for sizes and offsets of the new count; a draw before that throws. */
  slices: number
  /** How far a slice can move, in scene pixels: 100 by default. */
  offset: number
  /** Which way the slices move, in radians: 0 (sideways) by default; `radians(90)` moves them up and down. pixi-filters takes degrees: wrap a ported number in `radians()`. */
  direction: number
  /** What fills the gaps: `'transparent'` by default. */
  fillMode: GlitchFillMode
  /** Slices of about equal size when `refreshGlitch` makes them: false (any size) by default. */
  average: boolean
  /** Changes the colour channels' shift a little: 0 by default. */
  seed: number
  /** The red channel moved, `[x, y]` in scene pixels: `[0, 0]` by default. */
  red: [number, number]
  /** The green channel moved: `[0, 0]` by default. */
  green: [number, number]
  /** The blue channel moved: `[0, 0]` by default. */
  blue: [number, number]
  /** The smallest slice `refreshGlitch` makes, in pixels of `sampleSize`: 8 by default. */
  minSize: number
  /** How many pixels `minSize` is counted against: 512 by default. */
  sampleSize: number
  /** Each slice's height, top to bottom, as a part of the whole: they add up to 1. One per slice. */
  sizes: number[]
  /** Each slice's move, -1 to 1 of `offset`. One per slice. */
  offsets: number[]
}

export interface GlitchOptions extends FilterOptions {
  readonly slices?: number
  readonly offset?: number
  readonly direction?: number
  readonly fillMode?: GlitchFillMode
  readonly average?: boolean
  readonly seed?: number
  readonly red?: readonly [number, number]
  readonly green?: readonly [number, number]
  readonly blue?: readonly [number, number]
  readonly minSize?: number
  readonly sampleSize?: number
}

/**
 * The node cut into slices pushed sideways, as pixi-filters'
 * `GlitchFilter` (its defaults, its shader): a broken signal. The slices
 * start with random sizes and offsets; `refreshGlitch` draws new ones.
 *
 *   const broken = glitch({ slices: 10, red: [2, 0], blue: [-2, 0] })
 *   screen.filters = [broken]
 *   ticker(() => {
 *     if (Math.random() < 0.1) refreshGlitch(broken)
 *     draw(renderer, stage)
 *   }, { signal })
 */
export function glitch(options: GlitchOptions = {}): GlitchFilter {
  const { slices = 5, offset = 100, direction = 0, ...rest } = options
  const { fillMode = 'transparent', average = false, seed = 0, ...more } = rest
  const { red = [0, 0], green = [0, 0], blue = [0, 0], ...last } = more
  const { minSize = 8, sampleSize = 512, ...settings } = last
  const channels = {
    red: pointOf(red, "glitch's red"),
    green: pointOf(green, "glitch's green"),
    blue: pointOf(blue, "glitch's blue"),
  }
  const fields = { slices, offset, direction, fillMode, average, seed }
  const broken: GlitchFilter = {
    ...filterBase(settings),
    ...fields,
    ...channels,
    minSize,
    sampleSize,
    sizes: [],
    offsets: [],
    make,
  }
  refreshGlitch(broken)
  return broken
}

/**
 * New random sizes and offsets for `slices` slices, as pixi-filters'
 * `refresh`: each size at least `minSize` of `sampleSize`, shuffled; each
 * offset -1 to 1. Call it after changing `slices` (a draw before that
 * throws), or for a new look at the same count.
 *
 *   if (Math.random() < 0.1) refreshGlitch(broken)
 */
export function refreshGlitch(broken: GlitchFilter): void {
  const count = slicesOf(broken)
  const min = Math.min(broken.minSize / broken.sampleSize, 0.9 / count)
  const sizes: number[] = []
  let rest = 1
  for (let i = 0; i < count - 1; i++) {
    const size = broken.average
      ? Math.max((rest / (count - i)) * (1 - Math.random() * 0.6), min)
      : Math.max(Math.sqrt(1 / count) * rest * Math.random(), min)
    sizes.push(size)
    rest -= size
  }
  sizes.push(rest)
  broken.sizes = sizes
  shuffleGlitch(broken)
  broken.offsets = Array.from(
    { length: count },
    () => Math.random() * (Math.random() < 0.5 ? -1 : 1),
  )
}

/**
 * The slices' sizes in a new random order, as pixi-filters' `shuffle`.
 *
 *   shuffleGlitch(broken)
 */
export function shuffleGlitch(broken: GlitchFilter): void {
  const sizes = broken.sizes
  for (let i = sizes.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * i)
    ;[sizes[i], sizes[j]] = [sizes[j]!, sizes[i]!]
  }
}

/**
 * The most slices: the shader keeps two float arrays of the next power
 * of two, a vector per number, and two of 64 fit in the 224 uniform
 * vectors every WebGL 2 fragment shader is sure to have (two of 128
 * don't).
 */
const MAX_SLICES = 64

/** `slices`, checked: a whole number from 1 to `MAX_SLICES`, or it throws. */
function slicesOf(broken: GlitchFilter): number {
  const { slices } = broken
  if (Number.isInteger(slices) && slices >= 1 && slices <= MAX_SLICES)
    return slices
  throw new Error(
    `glass: glitch's slices is ${slices}; write a whole number, 1 to ${MAX_SLICES}`,
  )
}

/** Each fill mode's number in the shader: a mode left out is a type error. */
const FILL_MODE_INDEX = {
  transparent: 0,
  original: 1,
  loop: 2,
  clamp: 3,
  mirror: 4,
} as const satisfies Record<GlitchFillMode, number>

/**
 * One pass; no padding, as pixi-filters'. pixi-filters draws the slices
 * into a 4 × `sampleSize` canvas and the shader reads it as a texture;
 * here the shader gets the sizes and offsets themselves, as uniform
 * arrays, so glass needs no texture of its own (the canvas' rounding to
 * whole rows and 1/255 steps is gone).
 *
 * A `slices` that doesn't match `sizes` and `offsets` throws:
 * `refreshGlitch` gives them. The arrays are sized to the next power of
 * two, the rest zeros, and the shader stops at `uSlices`: changing the
 * count every frame reuses a handful of shaders instead of compiling one
 * per count.
 */
function make(broken: GlitchFilter): FilterPlan {
  const slices = slicesOf(broken)
  if (broken.sizes.length !== slices || broken.offsets.length !== slices)
    throw new Error(
      `glass: glitch has ${slices} slices but ${broken.sizes.length} sizes and ${broken.offsets.length} offsets; call refreshGlitch(filter) after changing slices`,
    )
  if (!Object.hasOwn(FILL_MODE_INDEX, broken.fillMode))
    throw new Error(
      `glass: glitch's fillMode is ${shown(broken.fillMode)}; write 'transparent', 'original', 'loop', 'clamp' or 'mirror'`,
    )
  const room = 2 ** Math.ceil(Math.log2(slices))
  const zeros = Array<number>(room - slices).fill(0)
  const uniforms = {
    uSlices: slices,
    uSizes: [...broken.sizes, ...zeros],
    uOffsets: [...broken.offsets, ...zeros],
    uSeed: broken.seed,
    uFillMode: FILL_MODE_INDEX[broken.fillMode],
    uOffset: broken.offset,
    uDirection: broken.direction,
    uRed: pointOf(broken.red, "glitch's red"),
    uGreen: pointOf(broken.green, "glitch's green"),
    uBlue: pointOf(broken.blue, "glitch's blue"),
  }
  return { passes: [{ fragment: GLITCH(room), uniforms }], padding: 0 }
}

/**
 * pixi-filters' glitch fragment, its map read from `uSizes` and
 * `uOffsets`. pixi-filters fills `uDimensions` with the input's frame
 * size and `uAspect` with its height over its width on every draw; here
 * that is the area being filtered, `uOutputFrame.zw`. Its coordinates
 * run y down from the top, as pixi-filters'. Two changes from
 * pixi-filters': the move is turned into texture coordinates each way
 * on its own, so a slice moves `offset` scene pixels up and down as it
 * does sideways (Pixi's scales the vertical move by the aspect twice),
 * and `original` fills a gap with the pixel as it was (Pixi's reads past
 * the node there).
 */
const GLITCH = (room: number) => `in vec2 vTextureCoord;
out vec4 finalColor;
const int ROOM = ${room.toFixed(0)};
uniform sampler2D uTexture;
uniform float uSlices;
uniform float uSizes[ROOM];
uniform float uOffsets[ROOM];
uniform float uSeed;
uniform float uFillMode;
uniform float uOffset;
uniform float uDirection;
uniform vec2 uRed;
uniform vec2 uGreen;
uniform vec2 uBlue;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uOutputFrame;
const int TRANSPARENT = 0;
const int ORIGINAL = 1;
const int LOOP = 2;
const int CLAMP = 3;
const int MIRROR = 4;
float sliceOffset(float ny) {
  float bottom = 0.0;
  for (int i = 0; i < ROOM; i++) {
    if (float(i) >= uSlices) break;
    bottom += uSizes[i];
    if (ny < bottom) return uOffsets[i];
  }
  return 0.0;
}
void main(void) {
  vec2 uDimensions = uOutputFrame.zw;
  float uAspect = uDimensions.y / uDimensions.x;
  vec2 textureCoord = vTextureCoord;
  vec2 coord = (textureCoord * uInputSize.xy) / uDimensions;
  if (coord.x > 1.0 || coord.y > 1.0) return;
  float sinDir = sin(uDirection);
  float cosDir = cos(uDirection);
  float cx = coord.x - 0.5;
  float cy = (coord.y - 0.5) * uAspect;
  float ny = (-sinDir * cx + cosDir * cy) / uAspect + 0.5;
  ny = ny > 1.0 ? 2.0 - ny : (ny < 0.0 ? -ny : ny);
  coord = textureCoord + vec2(cosDir, sinDir) * sliceOffset(ny) * uOffset / uInputSize.xy;
  int fillMode = int(uFillMode);
  if (fillMode == CLAMP) {
    coord = clamp(coord, uInputClamp.xy, uInputClamp.zw);
  } else {
    if (coord.x > uInputClamp.z) {
      if (fillMode == TRANSPARENT) discard;
      else if (fillMode == ORIGINAL) coord = textureCoord;
      else if (fillMode == LOOP) coord.x -= uInputClamp.z;
      else if (fillMode == MIRROR) coord.x = uInputClamp.z * 2.0 - coord.x;
    } else if (coord.x < uInputClamp.x) {
      if (fillMode == TRANSPARENT) discard;
      else if (fillMode == ORIGINAL) coord = textureCoord;
      else if (fillMode == LOOP) coord.x += uInputClamp.z;
      else if (fillMode == MIRROR) coord.x *= -uInputClamp.z;
    }
    if (coord.y > uInputClamp.w) {
      if (fillMode == TRANSPARENT) discard;
      else if (fillMode == ORIGINAL) coord = textureCoord;
      else if (fillMode == LOOP) coord.y -= uInputClamp.w;
      else if (fillMode == MIRROR) coord.y = uInputClamp.w * 2.0 - coord.y;
    } else if (coord.y < uInputClamp.y) {
      if (fillMode == TRANSPARENT) discard;
      else if (fillMode == ORIGINAL) coord = textureCoord;
      else if (fillMode == LOOP) coord.y += uInputClamp.w;
      else if (fillMode == MIRROR) coord.y *= -uInputClamp.w;
    }
  }
  finalColor.r = texture(uTexture, coord + uRed * (1.0 - uSeed * 0.4) / uInputSize.xy).r;
  finalColor.g = texture(uTexture, coord + uGreen * (1.0 - uSeed * 0.3) / uInputSize.xy).g;
  finalColor.b = texture(uTexture, coord + uBlue * (1.0 - uSeed * 0.2) / uInputSize.xy).b;
  finalColor.a = texture(uTexture, coord).a;
}`
