import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** An old CRT screen, as pixi-filters' `CRTFilter`: change any field whenever you like. */
export interface CrtFilter extends Filter {
  /** How much the lines bend, as on a curved screen: 1 by default; 0 keeps them straight. */
  curvature: number
  /** How wide the lines are: 1 by default; 0 draws none. */
  lineWidth: number
  /** How dark the lines are against the picture: 0.25 by default. */
  lineContrast: number
  /** Lines down the screen instead of across: false by default. */
  verticalLine: boolean
  /** How strong the grain is, 0 to 1: 0 (none) by default. */
  noise: number
  /** How big each grain is, in scene pixels: 1 by default. */
  noiseSize: number
  /** The vignette's size: smaller is a smaller dark edge. 0.3 by default; 0 draws none. */
  vignetting: number
  /** How dark the vignette is, 0 to 1: 1 by default. */
  vignettingAlpha: number
  /** How soft the vignette's edge is: 0.3 by default. */
  vignettingBlur: number
  /** Which grain: the same seed gives the same pattern, a new one moves it (change it each frame to animate it). 0 by default, which has grain too. */
  seed: number
  /** Where the lines are in their roll: advance it to move them. 0 by default. */
  time: number
}

export interface CrtOptions extends FilterOptions {
  readonly curvature?: number
  readonly lineWidth?: number
  readonly lineContrast?: number
  readonly verticalLine?: boolean
  readonly noise?: number
  readonly noiseSize?: number
  readonly vignetting?: number
  readonly vignettingAlpha?: number
  readonly vignettingBlur?: number
  readonly seed?: number
  readonly time?: number
}

/**
 * The node seen on an old CRT screen, as pixi-filters' `CRTFilter` (its
 * defaults, its shader): scanlines bent by `curvature`, grain and a dark
 * vignette. The grain and the vignette change only the colour: a
 * see-through node stays as see-through. Nothing moves by itself: `time`
 * rolls the lines and `seed` moves the grain, so advance them in your
 * ticker.
 *
 *   const screen = crt({ noise: 0.2, lineContrast: 0.3 })
 *   cabinet.filters = [screen]
 *   ticker(({ dt }) => {
 *     screen.time += dt / 1000 // the lines roll
 *     screen.seed = Math.random() // new grain
 *     draw(renderer, stage)
 *   }, { signal })
 */
export function crt(options: CrtOptions = {}): CrtFilter {
  const { curvature = 1, lineWidth = 1, lineContrast = 0.25, ...rest } = options
  const { verticalLine = false, noise = 0, noiseSize = 1, ...more } = rest
  const { vignetting = 0.3, vignettingAlpha = 1, vignettingBlur = 0.3 } = more
  const { seed = 0, time = 0 } = more
  const lines = { curvature, lineWidth, lineContrast, verticalLine }
  const vignette = { vignetting, vignettingAlpha, vignettingBlur }
  const fields = { ...lines, noise, noiseSize, ...vignette, seed, time }
  return { ...filterBase(settingsOf(more)), ...fields, make }
}

/** The options any filter takes, without the CRT's own. */
function settingsOf(options: CrtOptions): FilterOptions {
  const {
    vignetting: _v,
    vignettingAlpha: _a,
    vignettingBlur: _b,
    ...rest
  } = options
  const { seed: _s, time: _t, ...settings } = rest
  return settings
}

/** One pass; no padding, as Pixi's. */
function make(screen: CrtFilter): FilterPlan {
  const uniforms = uniformsOf(screen)
  return { passes: [{ fragment: CRT, uniforms }], padding: 0 }
}

/** The fields packed into Pixi's uniforms, as its setters pack them. */
function uniformsOf(screen: CrtFilter) {
  const { curvature, lineWidth, lineContrast, verticalLine } = screen
  const { vignetting, vignettingAlpha, vignettingBlur } = screen
  return {
    uLine: [curvature, lineWidth, lineContrast, verticalLine ? 1 : 0],
    uNoise: [screen.noise, screen.noiseSize],
    uVignette: [vignetting, vignettingAlpha, vignettingBlur],
    uSeed: screen.seed,
    uTime: screen.time,
  }
}

/**
 * pixi-filters' CRT fragment. Pixi fills `uDimensions` with the input's
 * frame size on every draw; here that is the area being filtered, which
 * every pass already gets as `uOutputFrame.zw`, so the shader reads it
 * there. The lines are worked out y down, as Pixi's: the filter's
 * texture rows run bottom up (Pixi's run top down), hence the -1 on
 * `dir.y`, so the lines start at the top and roll the same way. Three
 * changes from Pixi's: the grain is added to the colour only, times its
 * alpha as the picture is premultiplied (Pixi's adds the alpha to the
 * alpha too, doubling it); the vignette darkens the colour only (Pixi's
 * multiplies the alpha by itself); and the seed is added to where the
 * grain is read (Pixi's multiplies, so seed 0 gave no grain).
 */
const CRT = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uLine;
uniform vec2 uNoise;
uniform vec3 uVignette;
uniform float uSeed;
uniform float uTime;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
const float SQRT_2 = 1.414213;
float rand(vec2 co) {
  return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
}
float vignette(vec3 co, vec2 coord) {
  float outter = SQRT_2 - uVignette[0] * SQRT_2;
  vec2 dir = vec2(0.5) - coord;
  dir.y *= uOutputFrame.w / uOutputFrame.z;
  float darker = clamp((outter - length(dir) * SQRT_2) / (0.00001 + uVignette[2] * SQRT_2), 0.0, 1.0);
  return darker + (1.0 - darker) * (1.0 - uVignette[1]);
}
float noise(vec2 coord) {
  vec2 pixelCoord = coord * uInputSize.xy;
  pixelCoord.x = floor(pixelCoord.x / uNoise[1]);
  pixelCoord.y = floor(pixelCoord.y / uNoise[1]);
  return (rand(pixelCoord * uNoise[1] + uSeed) - 0.5) * uNoise[0];
}
vec3 interlaceLines(vec3 co, vec2 coord) {
  vec3 color = co;
  float curvature = uLine[0];
  float lineWidth = uLine[1];
  float lineContrast = uLine[2];
  float verticalLine = uLine[3];
  vec2 dir = vec2(coord * uInputSize.xy / uOutputFrame.zw - 0.5) * vec2(1.0, -1.0);
  float _c = curvature > 0. ? curvature : 1.;
  float k = curvature > 0. ? (length(dir * dir) * 0.25 * _c * _c + 0.935 * _c) : 1.;
  vec2 uv = dir * k;
  float v = verticalLine > 0.5 ? uv.x * uOutputFrame.z : uv.y * uOutputFrame.w;
  v *= min(1.0, 2.0 / lineWidth) / _c;
  float j = 1. + cos(v * 1.2 - uTime) * 0.5 * lineContrast;
  color *= j;
  float segment = verticalLine > 0.5 ? mod((dir.x + .5) * uOutputFrame.z, 4.) : mod((dir.y + .5) * uOutputFrame.w, 4.);
  color *= 0.99 + ceil(segment) * 0.015;
  return color;
}
void main() {
  finalColor = texture(uTexture, vTextureCoord);
  vec2 coord = vTextureCoord * uInputSize.xy / uOutputFrame.zw;
  if (uNoise[0] > 0.0 && uNoise[1] > 0.0) {
    float n = noise(vTextureCoord);
    finalColor.rgb += n * finalColor.a;
  }
  if (uVignette[0] > 0.) {
    float v = vignette(finalColor.rgb, coord);
    finalColor.rgb *= v;
  }
  if (uLine[1] > 0.0) {
    finalColor = vec4(interlaceLines(finalColor.rgb, vTextureCoord), finalColor.a);
  }
}`
