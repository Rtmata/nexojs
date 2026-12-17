import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'

/** An old film's look, as pixi-filters' `OldFilmFilter`: change any field whenever you like. */
export interface OldFilmFilter extends Filter {
  /** How much sepia, 0 to 1: 0.3 by default; 0 keeps the colours. */
  sepia: number
  /** How strong the grain is, 0 to 1: 0.3 by default. */
  noise: number
  /** How big each grain is, in scene pixels: 1 by default. */
  noiseSize: number
  /** How often scratches show, and how light (above 0) or dark (below): 0.5 by default; 0 draws none. */
  scratch: number
  /** How many scratches: 0.3 by default. They show only while `seed` is below it. */
  scratchDensity: number
  /** How wide the scratches are, in scene pixels: 1 by default. */
  scratchWidth: number
  /** The vignette's size: smaller is a smaller dark edge. 0.3 by default; 0 draws none. */
  vignetting: number
  /** How dark the vignette is, 0 to 1: 1 by default. */
  vignettingAlpha: number
  /** How soft the vignette's edge is: 0.3 by default. */
  vignettingBlur: number
  /** Which grain and which scratches: change it every frame for a moving film. 0 by default. */
  seed: number
}

export interface OldFilmOptions extends FilterOptions {
  readonly sepia?: number
  readonly noise?: number
  readonly noiseSize?: number
  readonly scratch?: number
  readonly scratchDensity?: number
  readonly scratchWidth?: number
  readonly vignetting?: number
  readonly vignettingAlpha?: number
  readonly vignettingBlur?: number
  readonly seed?: number
}

/**
 * The node as an old film, as pixi-filters' `OldFilmFilter` (its
 * defaults, its shader): sepia, grain, scratches and a dark vignette.
 * Nothing moves by itself: change `seed` in your ticker.
 *
 *   const film = oldFilm({ sepia: 0.5 })
 *   cabinet.filters = [film]
 *   ticker(() => {
 *     film.seed = Math.random() // new grain, new scratches
 *     draw(renderer, stage)
 *   }, { signal })
 */
export function oldFilm(options: OldFilmOptions = {}): OldFilmFilter {
  const {
    sepia = 0.3,
    noise = 0.3,
    noiseSize = 1,
    scratch = 0.5,
    scratchDensity = 0.3,
    scratchWidth = 1,
    vignetting = 0.3,
    vignettingAlpha = 1,
    vignettingBlur = 0.3,
    seed = 0,
    ...settings
  } = options
  const scratches = { scratch, scratchDensity, scratchWidth }
  const vignette = { vignetting, vignettingAlpha, vignettingBlur }
  const fields = { sepia, noise, noiseSize, ...scratches, ...vignette, seed }
  return { ...filterBase(settings), ...fields, make }
}

/** One pass, the fields packed into Pixi's uniforms; no padding, as Pixi's. */
function make(film: OldFilmFilter): FilterPlan {
  const uniforms = {
    uSepia: film.sepia,
    uNoise: [film.noise, film.noiseSize],
    uScratch: [film.scratch, film.scratchDensity, film.scratchWidth],
    uVignetting: [film.vignetting, film.vignettingAlpha, film.vignettingBlur],
    uSeed: film.seed,
  }
  return { passes: [{ fragment: OLD_FILM, uniforms }], padding: 0 }
}

/**
 * pixi-filters' old film fragment. Pixi fills `uDimensions` with the
 * input's frame size on every draw; here that is the area being
 * filtered, `uOutputFrame.zw`: the scratches fall where Pixi's do. Two
 * changes from Pixi's, as `crt`'s: the grain is added times the alpha,
 * as the picture is premultiplied (Pixi's adds it where the node is
 * see-through too, and lightens what shows through), and the seed is
 * added to where the grain is read (Pixi's multiplies, so seed 0 gave
 * one even darkening and no grain).
 */
const OLD_FILM = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uSepia;
uniform vec2 uNoise;
uniform vec3 uScratch;
uniform vec3 uVignetting;
uniform float uSeed;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
const float SQRT_2 = 1.414213;
const vec3 SEPIA_RGB = vec3(112.0 / 255.0, 66.0 / 255.0, 20.0 / 255.0);
float rand(vec2 co) {
  return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
}
vec3 Overlay(vec3 src, vec3 dst) {
  return vec3((dst.x <= 0.5) ? (2.0 * src.x * dst.x) : (1.0 - 2.0 * (1.0 - dst.x) * (1.0 - src.x)),
              (dst.y <= 0.5) ? (2.0 * src.y * dst.y) : (1.0 - 2.0 * (1.0 - dst.y) * (1.0 - src.y)),
              (dst.z <= 0.5) ? (2.0 * src.z * dst.z) : (1.0 - 2.0 * (1.0 - dst.z) * (1.0 - src.z)));
}
void main() {
  finalColor = texture(uTexture, vTextureCoord);
  vec3 color = finalColor.rgb;
  vec2 uv = vTextureCoord;
  if (uSepia > 0.0) {
    float gray = (color.x + color.y + color.z) / 3.0;
    vec3 grayscale = vec3(gray);
    color = Overlay(SEPIA_RGB, grayscale);
    color = grayscale + uSepia * (color - grayscale);
  }
  vec2 coord = uv * uInputSize.xy / uOutputFrame.zw;
  float vignette = uVignetting[0];
  float vignetteAlpha = uVignetting[1];
  float vignetteBlur = uVignetting[2];
  if (vignette > 0.0) {
    float outter = SQRT_2 - vignette * SQRT_2;
    vec2 dir = vec2(vec2(0.5, 0.5) - coord);
    dir.y *= uOutputFrame.w / uOutputFrame.z;
    float darker = clamp((outter - length(dir) * SQRT_2) / (0.00001 + vignetteBlur * SQRT_2), 0.0, 1.0);
    color.rgb *= darker + (1.0 - darker) * (1.0 - vignetteAlpha);
  }
  float scratch = uScratch[0];
  float scratchDensity = uScratch[1];
  float scratchWidth = uScratch[2];
  if (scratchDensity > uSeed && scratch != 0.0) {
    float phase = uSeed * 256.0;
    float s = mod(floor(phase), 2.0);
    float dist = 1.0 / scratchDensity;
    float d = distance(coord, vec2(uSeed * dist, abs(s - uSeed * dist)));
    if (d < uSeed * 0.6 + 0.4) {
      highp float period = scratchDensity * 10.0;
      float xx = coord.x * period + phase;
      float aa = abs(mod(xx, 0.5) * 4.0);
      float bb = mod(floor(xx / 0.5), 2.0);
      float yy = (1.0 - bb) * aa + bb * (2.0 - aa);
      float kk = 2.0 * period;
      float dw = scratchWidth / uOutputFrame.z * (0.75 + uSeed);
      float dh = dw * kk;
      float tine = (yy - (2.0 - dh));
      if (tine > 0.0) {
        float _sign = sign(scratch);
        tine = s * tine / period + scratch + 0.1;
        tine = clamp(tine + 1.0, 0.5 + _sign * 0.5, 1.5 + _sign * 0.5);
        color.rgb *= tine;
      }
    }
  }
  float noise = uNoise[0];
  float noiseSize = uNoise[1];
  if (noise > 0.0 && noiseSize > 0.0) {
    vec2 pixelCoord = uv * uInputSize.xy;
    pixelCoord.x = floor(pixelCoord.x / noiseSize);
    pixelCoord.y = floor(pixelCoord.y / noiseSize);
    float _noise = rand(pixelCoord * noiseSize + uSeed) - 0.5;
    color += _noise * noise * finalColor.a;
  }
  finalColor.rgb = color;
}`
