import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pairOf } from './point'

/** A circle of the picture swollen out or pinched in, as pixi-filters' `BulgePinchFilter`. */
export interface BulgePinchFilter extends Filter {
  /** The circle's centre, `[x, y]` from 0 to 1 over the filtered area, from its top left (a number is both): the middle by default. */
  center: number | [number, number]
  /** The circle's radius, in the filter's pixels: 100 by default. */
  radius: number
  /** -1 (a strong pinch) to 1 (a strong bulge); 0 changes nothing. 1 by default. */
  strength: number
}

export interface BulgePinchOptions extends FilterOptions {
  /** A number is both `x` and `y`. */
  readonly center?: number | readonly [number, number]
  readonly radius?: number
  readonly strength?: number
}

/**
 * The picture inside a circle bulged or pinched, as pixi-filters'
 * `BulgePinchFilter` (its defaults, its shader).
 *
 *   const lens = bulgePinch({ radius: 40, strength: 0.6 })
 *   map.filters = [lens]
 *   lens.center = [0.25, 0.5] // the next draw swells the left part
 */
export function bulgePinch(options: BulgePinchOptions = {}): BulgePinchFilter {
  const { center = 0.5, radius = 100, strength = 1, ...settings } = options
  const both = pairOf(center, "bulgePinch's center")
  return { ...filterBase(settings), center: both, radius, strength, make }
}

/** One pass, no padding, as Pixi's. */
function make(lens: BulgePinchFilter): FilterPlan {
  const uniforms = {
    uCenter: pairOf(lens.center, "bulgePinch's center"),
    uRadius: lens.radius,
    uStrength: lens.strength,
  }
  return { passes: [{ fragment: BULGE_PINCH, uniforms }], padding: 0 }
}

/**
 * pixi-filters' bulge-pinch fragment. Pixi fills `uDimensions` with the
 * input's frame size on every draw; here that is the area being
 * filtered, which every pass already gets as `uOutputFrame.zw`. The
 * centre is given from the top, as in Pixi; the filter's texture rows
 * run bottom up (Pixi's run top down), hence `1.0 - uCenter.y`.
 */
const BULGE_PINCH = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uStrength;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uOutputFrame;
void main() {
  vec2 center = vec2(uCenter.x, 1.0 - uCenter.y) * uOutputFrame.zw;
  vec2 coord = vTextureCoord * uInputSize.xy;
  coord -= center;
  float distance = length(coord);
  if (distance < uRadius) {
    float percent = distance / uRadius;
    if (uStrength > 0.0) {
      coord *= mix(1.0, smoothstep(0.0, uRadius / distance, percent), uStrength * 0.75);
    } else {
      coord *= mix(1.0, pow(percent, 1.0 + uStrength * 0.75) * uRadius / distance, 1.0 - percent);
    }
  }
  coord += center;
  coord /= uInputSize.xy;
  vec2 clampedCoord = clamp(coord, uInputClamp.xy, uInputClamp.zw);
  vec4 color = texture(uTexture, clampedCoord);
  if (coord != clampedCoord) {
    color *= max(0.0, 1.0 - length(coord - clampedCoord));
  }
  finalColor = color;
}`
