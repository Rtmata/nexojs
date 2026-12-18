/**
 * What reduced motion does to an animation: `false` leaves it alone
 * (it is essential), `'jump'` makes all of it jump to the end, and the
 * default follows WCAG — only what moves jumps.
 */
export type Reduce = false | 'jump'

/**
 * The properties whose change is "motion" by WCAG 2.3.3: an element that
 * "moves into place or changes size", so whatever changes its perceived
 * size, shape or position — where it sits, how big it or its text is,
 * the room around it, where its background sits, the geometry of an SVG
 * shape. Color and opacity are not motion; blur is (the errata dropped it
 * from the exceptions), so filters count only when they blur.
 */
const MOVING = new Set([
  // where it sits, and how it turns or bends
  ...['transform', 'translate', 'scale', 'rotate', 'zoom'],
  ...['transform-origin', 'perspective', 'perspective-origin'],
  ...['top', 'right', 'bottom', 'left', 'inset'],
  // its size, and its text's
  ...['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height'],
  ...['inline-size', 'block-size', 'aspect-ratio'],
  ...['font-size', 'line-height', 'letter-spacing', 'word-spacing'],
  // the room it takes in a layout
  ...['margin', 'padding', 'gap', 'row-gap', 'column-gap'],
  ...['flex', 'flex-basis', 'flex-grow', 'flex-shrink'],
  ...['grid-template', 'grid-template-columns', 'grid-template-rows'],
  // its shape and its edges
  ...['border-radius', 'clip-path', 'outline-width', 'outline-offset'],
  ...['stroke-width'],
  // what is drawn inside it, and where
  ...['object-position', 'background-position', 'background-size'],
  ...['mask-position', 'mask-size'],
  // an SVG shape's geometry
  ...['d', 'r', 'rx', 'ry', 'cx', 'cy', 'x', 'y'],
])
/**
 * The longhands and the families: `margin-top`, `padding-inline-start`,
 * `inset-block-end` (and `inset-block` itself), `border-top-left-radius`,
 * `border-start-end-radius`, `border-width` and `border-top-width`,
 * `background-position-x`, `mask-position-y`, and every `offset-*` (motion
 * along a path). A camelCase name reaches here as kebab-case.
 */
const MOVING_FAMILIES = [
  /^(margin|padding|inset)-/,
  /^border-[a-z]+-[a-z]+-radius$/,
  /^border(-[a-z]+)*-width$/,
  /^(background|mask)-position-[xy]$/,
  /^offset(-|$)/,
]
const BLURRING = new Set(['filter', 'backdrop-filter'])

/**
 * Whether animating `property` through `values` is motion (WCAG 2.3.3),
 * for an element under reduced motion. Takes CSS or WAAPI (camelCase)
 * names.
 *
 *   movesThings('translate', ['0 24px', '0 0']) // true
 *   movesThings('opacity', [0, 1])              // false
 */
export function movesThings(property: string, values: unknown[]): boolean {
  const name = cssName(property)
  if (MOVING.has(name) || MOVING_FAMILIES.some((family) => family.test(name)))
    return true
  return BLURRING.has(name) && values.some((v) => String(v).includes('blur('))
}

/**
 * A WAAPI (camelCase) property name as CSS writes it; a custom property as
 * it is. WAAPI writes CSS `offset` as `cssOffset` and `float` as
 * `cssFloat`, as their own `offset` key is the frame's place.
 */
export function cssName(property: string): string {
  if (property.startsWith('--')) return property
  if (property === 'cssOffset' || property === 'cssFloat')
    return property.slice(3).toLowerCase()
  return property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}
