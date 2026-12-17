import type { Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { pointOf } from './point'

/** A swirl around a point, as pixi-filters' `TwistFilter`: change any field whenever you like. */
export interface TwistFilter extends Filter {
  /** How far the swirl reaches from `center`, in scene pixels: 200 by default. */
  radius: number
  /** How much the middle turns, in radians: 4 by default; 0 turns nothing. */
  angle: number
  /** The swirl's middle, `[x, y]` in scene pixels from the top-left: `[0, 0]` by default. */
  center: [number, number]
  /** Room around the node for the swirl, in scene pixels: 20 by default, as Pixi's. */
  padding: number
}

export interface TwistOptions extends FilterOptions {
  readonly radius?: number
  readonly angle?: number
  readonly center?: readonly [number, number]
  readonly padding?: number
}

/**
 * The node swirled around `center`, as pixi-filters' `TwistFilter` (its
 * defaults, its shader): pixels within `radius` turn, the middle by
 * `angle` and less towards the edge.
 *
 *   const swirl = twist({ center: [80, 60], radius: 50, angle: 0 })
 *   portal.filters = [swirl]
 *   swirl.angle = 3 // the portal opens
 */
export function twist(options: TwistOptions = {}): TwistFilter {
  const {
    radius = 200,
    angle = 4,
    center = [0, 0],
    padding = 20,
    ...settings
  } = options
  const middle = { center: pointOf(center, "twist's center") }
  return { ...filterBase(settings), radius, angle, ...middle, padding, make }
}

/** One pass, padded as the filter says. */
function make(swirl: TwistFilter): FilterPlan {
  const uniforms = {
    uTwist: [swirl.radius, swirl.angle],
    uCenter: pointOf(swirl.center, "twist's center"),
  }
  return { passes: [{ fragment: TWIST, uniforms }], padding: swirl.padding }
}

/**
 * pixi-filters' twist fragment, its `uOffset` named `uCenter`: `center`
 * is measured from the top and the swirl turns the way Pixi's does.
 */
const TWIST = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec2 uTwist;
uniform vec2 uCenter;
uniform vec4 uInputSize;
vec2 mapCoord(vec2 coord) {
  coord *= uInputSize.xy;
  coord += uInputSize.zw;
  return coord;
}
vec2 unmapCoord(vec2 coord) {
  coord -= uInputSize.zw;
  coord /= uInputSize.xy;
  return coord;
}
vec2 twist(vec2 coord) {
  coord -= uCenter;
  float dist = length(coord);
  float uRadius = uTwist[0];
  float uAngle = uTwist[1];
  if (dist < uRadius) {
    float ratioDist = (uRadius - dist) / uRadius;
    float angleMod = ratioDist * ratioDist * uAngle;
    float s = sin(angleMod);
    float c = cos(angleMod);
    coord = vec2(coord.x * c - coord.y * s, coord.x * s + coord.y * c);
  }
  coord += uCenter;
  return coord;
}
void main(void) {
  vec2 coord = mapCoord(vTextureCoord);
  coord = twist(coord);
  coord = unmapCoord(coord);
  finalColor = texture(uTexture, coord);
}`
