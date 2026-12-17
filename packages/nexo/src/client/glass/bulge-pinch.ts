import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pairOf } from './point'

/** A circle of the picture swollen out or pinched in, as pixi-filters' `BulgePinchFilter`. */
export interface BulgePinchFilter extends Filter {
  /** The circle's centre, `[x, y]` in scene pixels from the top-left (a number is both); `null` (the default) is the middle of the area filtered. */
  center: number | [number, number] | null
  /** The circle's radius, in scene pixels: 100 by default. */
  radius: number
  /** -1 (a strong pinch) to 1 (a strong bulge); 0 changes nothing. 1 by default. */
  strength: number
}

export interface BulgePinchOptions extends FilterOptions {
  /** A number is both `x` and `y`. */
  readonly center?: number | readonly [number, number] | null
  readonly radius?: number
  readonly strength?: number
}

/**
 * The picture inside a circle bulged or pinched, as pixi-filters'
 * `BulgePinchFilter` (its defaults, its shader): in the middle of the
 * area filtered unless `center` is given. A `center` given is in scene
 * pixels, as `zoomBlur`'s and `twist`'s are (pixi-filters takes 0 to 1
 * over the area).
 *
 *   const lens = bulgePinch({ radius: 40, strength: 0.6 })
 *   map.filters = [lens]
 *   lens.center = [40, 60] // the next draw swells around that point
 */
export function bulgePinch(options: BulgePinchOptions = {}): BulgePinchFilter {
  const { center = null, radius = 100, strength = 1, ...settings } = options
  const both = center === null ? null : pairOf(center, "bulgePinch's center")
  return { ...filterBase(settings), center: both, radius, strength, make }
}

/** One pass, no padding, as Pixi's; without a `center`, the shader takes the middle of the area it gets. */
function make(lens: BulgePinchFilter): FilterPlan {
  const atMiddle = lens.center === null
  const uniforms = {
    uCenter: atMiddle ? [0, 0] : pairOf(lens.center, "bulgePinch's center"),
    uAtMiddle: atMiddle ? 1 : 0,
    uRadius: lens.radius,
    uStrength: lens.strength,
  }
  return { passes: [{ fragment: BULGE_PINCH, uniforms }], padding: 0 }
}

/**
 * pixi-filters' bulge-pinch fragment, its centre in scene pixels from
 * the top (Pixi's is 0 to 1 over the area), or the middle of the area
 * filtered (`uOutputFrame.zw`) with `uAtMiddle`. The very centre stays
 * as it is: at a distance of 0 the pinch would divide 0 by 0.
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
uniform float uAtMiddle;
void main() {
  vec2 center = uAtMiddle > 0.5 ? uOutputFrame.zw * 0.5 : uCenter;
  vec2 coord = vTextureCoord * uInputSize.xy;
  coord -= center;
  float distance = length(coord);
  if (distance > 0.0 && distance < uRadius) {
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
