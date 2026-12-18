import type { ColorSource, Filter, FilterPlan } from '../line/nodes'
import { rgb } from '../color/css'
import { filterBase, type FilterOptions } from './filter'
import { shown } from './point'

/** A line around the node's shape, as pixi-filters' `OutlineFilter`: change any field whenever you like. */
export interface OutlineFilter extends Filter {
  /** How thick the line is, in scene pixels: 1 by default. It is the padding too, as Pixi's. */
  thickness: number
  /** The line's colour, any `ColorSource`: black (`0x000000`) by default. */
  color: ColorSource
  /** How opaque the line is, 0 to 1: 1 by default. */
  alpha: number
  /** How many directions are looked in, 0 to 1 (of 100): 0.1 by default. Higher is rounder and slower. */
  quality: number
  /** The line alone, the node's own pixels left out: false by default. */
  knockout: boolean
}

export interface OutlineOptions extends FilterOptions {
  readonly thickness?: number
  readonly color?: ColorSource
  readonly alpha?: number
  readonly quality?: number
  readonly knockout?: boolean
}

/**
 * A line around what the node draws, as pixi-filters' `OutlineFilter`
 * (its defaults, its shader): each pixel outside the shape takes the
 * line's colour when something opaque lies within `thickness` of it.
 *
 *   const edge = outline({ thickness: 3, color: 'gold' })
 *   cabinet.filters = [edge]
 *   edge.knockout = true // only the line
 */
export function outline(options: OutlineOptions = {}): OutlineFilter {
  const {
    thickness = 1,
    color = 0x000000,
    alpha = 1,
    quality = 0.1,
    knockout = false,
    ...settings
  } = options
  const fields = { thickness, color, alpha, quality, knockout }
  return { ...filterBase(settings), ...fields, make }
}

/**
 * One pass, padded by the thickness as Pixi's; a thickness below 0 or
 * not finite throws (the padding would be below 0). The number of directions
 * is a constant of the shader, as Pixi writes it (`getAngleStep`): a new
 * quality is a new shader, compiled once.
 */
function make(edge: OutlineFilter): FilterPlan {
  if (!(Number.isFinite(edge.thickness) && edge.thickness >= 0))
    throw new Error(
      `glass: outline's thickness is ${shown(edge.thickness)}; write a number of scene pixels, 0 or more`,
    )
  const steps = Math.max(edge.quality * 100, 1)
  const angleStep = ((Math.PI * 2) / steps).toFixed(7)
  const uniforms = {
    uThickness: edge.thickness,
    uColor: rgb(edge.color, 'glass', 'alpha'),
    uAlpha: edge.alpha,
    uKnockout: edge.knockout ? 1 : 0,
  }
  const fragment = OUTLINE(angleStep)
  return { passes: [{ fragment, uniforms }], padding: edge.thickness }
}

/**
 * pixi-filters' outline fragment. Pixi divides the thickness by the
 * input's size on every draw; here the shader does it with `uInputSize`,
 * so the thickness is in scene pixels. A circle reads the same
 * either way up: no flip.
 */
const OUTLINE = (angleStep: string) => `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uThickness;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uKnockout;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
const float DOUBLE_PI = 2. * 3.14159265358979323846264;
const float ANGLE_STEP = ${angleStep};
float outlineMaxAlphaAtPos(vec2 pos) {
  vec2 thickness = uThickness * uInputSize.zw;
  if (thickness.x == 0. || thickness.y == 0.) {
    return 0.;
  }
  vec4 displacedColor;
  vec2 displacedPos;
  float maxAlpha = 0.;
  for (float angle = 0.; angle <= DOUBLE_PI; angle += ANGLE_STEP) {
    displacedPos.x = vTextureCoord.x + thickness.x * cos(angle);
    displacedPos.y = vTextureCoord.y + thickness.y * sin(angle);
    displacedColor = texture(uTexture, clamp(displacedPos, uInputClamp.xy, uInputClamp.zw));
    maxAlpha = max(maxAlpha, displacedColor.a);
  }
  return maxAlpha;
}
void main(void) {
  vec4 sourceColor = texture(uTexture, vTextureCoord);
  vec4 contentColor = sourceColor * float(uKnockout < 0.5);
  float outlineAlpha = uAlpha * outlineMaxAlphaAtPos(vTextureCoord.xy) * (1. - sourceColor.a);
  vec4 outlineColor = vec4(vec3(uColor) * outlineAlpha, outlineAlpha);
  finalColor = contentColor + outlineColor;
}`
