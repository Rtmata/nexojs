import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pointOf } from './point'

/** A ring rippling out from a point, as pixi-filters' `ShockwaveFilter`: change any field whenever you like. */
export interface ShockwaveFilter extends Filter {
  /** Where the ring starts, `[x, y]` in the filter's pixels from the top-left: `[0, 0]` by default. */
  center: [number, number]
  /** How fast the ring grows, in the filter's pixels per unit of `time`: 500 by default. */
  speed: number
  /** How far the ring pushes the pixels: 30 by default. */
  amplitude: number
  /** How wide the ring is, in the filter's pixels: 160 by default. */
  wavelength: number
  /** How bright the ring is: 1 (as the picture) by default. */
  brightness: number
  /** How far the ring goes before it is gone, in the filter's pixels; below 0 (`-1`, the default) is forever. */
  radius: number
  /** How long the ring has grown, in seconds at `speed` pixels per second: advance it to move the ring. 0 by default. */
  time: number
}

export interface ShockwaveOptions extends FilterOptions {
  readonly center?: readonly [number, number]
  readonly speed?: number
  readonly amplitude?: number
  readonly wavelength?: number
  readonly brightness?: number
  readonly radius?: number
  readonly time?: number
}

/**
 * A shockwave over the node, as pixi-filters' `ShockwaveFilter` (its
 * defaults, its shader): a ring of radius `time * speed` around
 * `center` that pushes the pixels it crosses and fades as it nears
 * `radius`. Nothing moves by itself: advance `time` in your ticker.
 *
 *   const blast = shockwave({ center: [80, 60], radius: 120 })
 *   screen.filters = [blast]
 *   ticker(({ dt }) => {
 *     blast.time += dt / 1000 // the ring grows
 *     draw(renderer, stage)
 *   }, { signal })
 */
export function shockwave(options: ShockwaveOptions = {}): ShockwaveFilter {
  const {
    center = [0, 0],
    speed = 500,
    amplitude = 30,
    wavelength = 160,
    brightness = 1,
    radius = -1,
    time = 0,
    ...settings
  } = options
  const ring = { speed, amplitude, wavelength, brightness, radius, time }
  const at = { center: pointOf(center, "shockwave's center") }
  return { ...filterBase(settings), ...at, ...ring, make }
}

/** One pass, the ring packed into Pixi's `uWave`; no padding, as Pixi's. */
function make(blast: ShockwaveFilter): FilterPlan {
  const { amplitude, wavelength, brightness, radius } = blast
  const uniforms = {
    uCenter: pointOf(blast.center, "shockwave's center"),
    uTime: blast.time,
    uSpeed: blast.speed,
    uWave: [amplitude, wavelength, brightness, radius],
  }
  return { passes: [{ fragment: SHOCKWAVE, uniforms }], padding: 0 }
}

/**
 * pixi-filters' shockwave fragment (its WebGL one, with `brightness`).
 * The filter's texture rows run bottom up (Pixi's run top down), so the
 * shader works in Pixi's coordinates, `flipY`, and turns its read back:
 * `center` is measured from the top.
 */
const SHOCKWAVE = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec2 uCenter;
uniform float uTime;
uniform float uSpeed;
uniform vec4 uWave;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uOutputFrame;
const float PI = 3.14159;
vec2 flipY(vec2 coord) {
  return vec2(coord.x, uOutputFrame.w * uInputSize.w - coord.y);
}
void main() {
  float uAmplitude = uWave[0];
  float uWavelength = uWave[1];
  float uBrightness = uWave[2];
  float uRadius = uWave[3];
  float halfWavelength = uWavelength * 0.5 / uInputSize.x;
  float maxRadius = uRadius / uInputSize.x;
  float currentRadius = uTime * uSpeed / uInputSize.x;
  float fade = 1.0;
  if (maxRadius > 0.0) {
    if (currentRadius > maxRadius) {
      finalColor = texture(uTexture, vTextureCoord);
      return;
    }
    fade = 1.0 - pow(currentRadius / maxRadius, 2.0);
  }
  vec2 uv = flipY(vTextureCoord);
  vec2 dir = vec2(uv - uCenter / uInputSize.xy);
  dir.y *= uInputSize.y / uInputSize.x;
  float dist = length(dir);
  if (dist <= 0.0 || dist < currentRadius - halfWavelength || dist > currentRadius + halfWavelength) {
    finalColor = texture(uTexture, vTextureCoord);
    return;
  }
  vec2 diffUV = normalize(dir);
  float diff = (dist - currentRadius) / halfWavelength;
  float p = 1.0 - pow(abs(diff), 2.0);
  float powDiff = 1.25 * sin(diff * PI) * p * (uAmplitude * fade);
  vec2 offset = diffUV * powDiff / uInputSize.xy;
  vec2 coord = uv + offset;
  vec2 clampedCoord = clamp(coord, uInputClamp.xy, uInputClamp.zw);
  vec4 color = texture(uTexture, flipY(clampedCoord));
  if (coord != clampedCoord) {
    color *= max(0.0, 1.0 - length(coord - clampedCoord));
  }
  color.rgb *= 1.0 + (uBrightness - 1.0) * p * fade;
  finalColor = color;
}`
