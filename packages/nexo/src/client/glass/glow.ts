import type { ColorSource, Filter, FilterPlan } from '../line/nodes'
import { filterBase, type FilterOptions } from './filter'
import { rgb } from '../color/css'
import { shown } from './point'

/** A glow around the node's edges, as pixi-filters' `GlowFilter`: change any field whenever you like. */
export interface GlowFilter extends Filter {
  /** How far the glow reaches, in scene pixels (whole ones, rounded): 10 by default; 0 draws no glow. */
  distance: number
  /** How strong the glow is outside the node: 4 by default. */
  outerStrength: number
  /** How strong it is inside, from the edge in: 0 by default. */
  innerStrength: number
  /** The glow's colour: any `ColorSource`. White (0xffffff) by default. */
  color: ColorSource
  /** How opaque the glow is, 0 (none) to 1: 1 by default. */
  alpha: number
  /** Above 0, up to 1: higher reads more directions around each pixel, smoother and slower. 0.1 by default. */
  quality: number
  /** The glow alone, without the node: false by default. */
  knockout: boolean
}

export interface GlowOptions extends FilterOptions {
  readonly distance?: number
  readonly outerStrength?: number
  readonly innerStrength?: number
  readonly color?: ColorSource
  readonly alpha?: number
  readonly quality?: number
  readonly knockout?: boolean
}

/**
 * A glow along the node's edges, as pixi-filters' `GlowFilter` (its
 * defaults, its shader): each pixel looks `distance` pixels around it
 * for the node's alpha, and glows by how much it finds.
 *
 *   const halo = glow({ color: 'gold', distance: 15 })
 *   coin.filters = [halo]
 *   halo.outerStrength = 2 // softer on the next draw
 */
export function glow(options: GlowOptions = {}): GlowFilter {
  const {
    distance = 10,
    outerStrength = 4,
    innerStrength = 0,
    ...rest
  } = options
  const { color = 0xffffff, alpha = 1, quality = 0.1, ...more } = rest
  const { knockout = false, ...settings } = more
  const strengths = { distance, outerStrength, innerStrength }
  const fields = { ...strengths, color, alpha, quality, knockout }
  return { ...filterBase(settings), ...fields, make }
}

/**
 * One pass, its loop's bounds written into the shader as pixi-filters
 * writes them (a GLSL loop needs constants); a new distance or quality
 * is a new shader, compiled once. The distance is rounded once, so the
 * loop, the angle's step and the padding read the same; at 0 there is no
 * glow: the picture is drawn as it is, or nothing with `knockout`. A
 * distance below 0 or not finite, or a quality not above 0, throws (the
 * shader would not compile).
 */
function make(halo: GlowFilter): FilterPlan {
  if (!(Number.isFinite(halo.distance) && halo.distance >= 0))
    throw new Error(
      `glass: glow's distance is ${shown(halo.distance)}; write whole scene pixels, 0 or more`,
    )
  if (!(Number.isFinite(halo.quality) && halo.quality > 0))
    throw new Error(
      `glass: glow's quality is ${shown(halo.quality)}; write a number above 0`,
    )
  const distance = Math.round(halo.distance)
  if (distance === 0)
    return { passes: halo.knockout ? [{ fragment: NOTHING }] : [], padding: 0 } // no glow: the picture as it is, or, knocked out, nothing
  const uniforms = {
    uStrength: [halo.innerStrength, halo.outerStrength],
    uColor: rgb(halo.color, 'glass', 'alpha'),
    uAlpha: halo.alpha,
    uKnockout: halo.knockout ? 1 : 0,
  }
  const angleStep = Math.min(1 / halo.quality / distance, Math.PI * 2)
  const fragment = GLOW(`${distance.toFixed(0)}.0`, angleStep.toFixed(7))
  return { passes: [{ fragment, uniforms }], padding: distance }
}

/** What a knocked-out glow with no glow leaves: nothing. */
const NOTHING = `out vec4 finalColor;
void main(void) {
  finalColor = vec4(0.0);
}`

/** pixi-filters' glow fragment: it looks all the way around, so it reads the same either way up. */
const GLOW = (distance: string, angleStep: string) => `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec2 uStrength;
uniform vec3 uColor;
uniform float uKnockout;
uniform float uAlpha;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
const float PI = 3.14159265358979323846264;
const float DIST = ${distance};
const float ANGLE_STEP_SIZE = ${angleStep};
const float ANGLE_STEP_NUM = ceil(PI * 2. / ANGLE_STEP_SIZE);
const float MAX_TOTAL_ALPHA = ANGLE_STEP_NUM * DIST * (DIST + 1.) / 2.;
void main(void) {
  vec2 px = vec2(1.) / uInputSize.xy;
  float totalAlpha = 0.;
  vec2 direction;
  vec2 displaced;
  vec4 curColor;
  for (float angle = 0.; angle < PI * 2.; angle += ANGLE_STEP_SIZE) {
    direction = vec2(cos(angle), sin(angle)) * px;
    for (float curDistance = 0.; curDistance < DIST; curDistance++) {
      displaced = clamp(vTextureCoord + direction * (curDistance + 1.), uInputClamp.xy, uInputClamp.zw);
      curColor = texture(uTexture, displaced);
      totalAlpha += (DIST - curDistance) * curColor.a;
    }
  }
  curColor = texture(uTexture, vTextureCoord);
  vec4 glowColor = vec4(uColor, uAlpha);
  bool knockout = uKnockout > .5;
  float innerStrength = uStrength[0];
  float outerStrength = uStrength[1];
  float alphaRatio = totalAlpha / MAX_TOTAL_ALPHA;
  float innerGlowAlpha = (1. - alphaRatio) * innerStrength * curColor.a * uAlpha;
  float innerGlowStrength = min(1., innerGlowAlpha);
  vec4 innerColor = mix(curColor, glowColor, innerGlowStrength);
  float outerGlowAlpha = alphaRatio * outerStrength * (1. - curColor.a) * uAlpha;
  float outerGlowStrength = min(1. - innerColor.a, outerGlowAlpha);
  vec4 outerGlowColor = outerGlowStrength * glowColor.rgba;
  if (knockout) {
    float resultAlpha = outerGlowAlpha + innerGlowAlpha;
    finalColor = vec4(glowColor.rgb * resultAlpha, resultAlpha);
  } else {
    finalColor = innerColor + outerGlowColor;
  }
}`
