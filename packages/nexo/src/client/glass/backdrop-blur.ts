import type { Filter, FilterPlan } from '../line/nodes'
import { blurPasses } from './blur'
import { filterBase, type FilterOptions } from './filter'

/** Frosted glass, as pixi-filters' `BackdropBlurFilter`: change any field whenever you like. */
export interface BackdropBlurFilter extends Filter {
  /** How far what is behind spreads, in the filter's pixels, both ways: 8 by default. */
  strength: number
  /** The horizontal strength; `null` takes `strength`. */
  strengthX: number | null
  /** The vertical strength; `null` takes `strength`. */
  strengthY: number | null
  /** The blur's passes each way: more is smoother and slower. 4 by default. */
  quality: number
  /** Texels the blur reads per pass: 5, 7, 9, 11, 13 or 15. 5 by default. */
  kernelSize: number
}

export interface BackdropBlurOptions extends FilterOptions {
  readonly strength?: number
  readonly strengthX?: number | null
  readonly strengthY?: number | null
  readonly quality?: number
  readonly kernelSize?: number
}

/**
 * What is behind the node blurred, and the node drawn sharp over it, as
 * pixi-filters' `BackdropBlurFilter` (Pixi's `BlurFilter` defaults, its
 * blend shader): frosted glass. It reads what is below (`backdrop` is
 * on), so the node needs some see-through parts to show it: where the
 * node is opaque only the node shows, where it is empty nothing is
 * drawn. No padding, as pixi-filters'.
 *
 *   const frost = backdropBlur({ strength: 12 })
 *   panel.filters = [frost] // a translucent panel over the game
 */
export function backdropBlur(
  options: BackdropBlurOptions = {},
): BackdropBlurFilter {
  const { strength = 8, strengthX = null, strengthY = null, ...rest } = options
  const { quality = 4, kernelSize = 5, ...settings } = rest
  const fields = { strength, strengthX, strengthY, quality, kernelSize }
  return { ...filterBase(settings), backdrop: true, ...fields, make }
}

/**
 * What is behind (`uBackTexture`) copied in, blurred with `blur`'s
 * passes, then the node (`uFilterInput`) over it. pixi-filters blurs
 * its back texture straight; here a pass reads only `uTexture` for its
 * picture, so a first pass copies the backdrop in (one pass more, the
 * same picture).
 */
function make(frost: BackdropBlurFilter): FilterPlan {
  const x = frost.strengthX ?? frost.strength
  const y = frost.strengthY ?? frost.strength
  const { quality, kernelSize } = frost
  const blurred = blurPasses([x, y], quality, kernelSize, 'backdropBlur')
  const passes = [{ fragment: BACKDROP }, ...blurred, { fragment: OVER }]
  return { passes, padding: 0 }
}

/** What is behind the node, as the first picture to blur. */
const BACKDROP = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uBackTexture;
void main(void) {
  finalColor = texture(uBackTexture, vTextureCoord);
}`

/**
 * pixi-filters' backdrop blend: where the node is, its colour mixed
 * over the blurred backdrop by its alpha, opaque; where it is empty,
 * nothing (the pass's target starts clear).
 */
const OVER = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uFilterInput;
void main(void) {
  vec4 front = texture(uFilterInput, vTextureCoord);
  vec4 back = texture(uTexture, vTextureCoord);
  if (front.a == 0.0) {
    discard;
  }
  vec3 color = mix(back.rgb, front.rgb / front.a, front.a);
  finalColor = vec4(color, 1.0);
}`
