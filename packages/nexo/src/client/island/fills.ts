import type { ColorSource, TextureLike } from '../line/nodes'
import { apply, IDENTITY, inverse, type Matrix } from './matrix'
import { canvasColor, context2d } from './text'

/** One colour of a gradient, and where it is along it: 0 at the start, 1 at the end. */
export interface ColorStop {
  readonly offset: number
  readonly color: ColorSource
}

/**
 * Where a paint's `matrix` places it: `local`, 0 to 1 over the box of
 * each shape it fills on its own (`[0, 0]` its top left, `[1, 1]` its
 * bottom right); `global`, in the graphics node's own pixels.
 */
export type TextureSpace = 'local' | 'global'

/** A gradient along a line, as plain data that can't change: make it once, fill with it every frame. */
export interface LinearGradient {
  readonly kind: 'linearGradient'
  readonly start: readonly [number, number]
  readonly end: readonly [number, number]
  readonly colorStops: readonly ColorStop[]
  readonly textureSpace: TextureSpace
  /** Places the gradient's space (where `start` and `end` are) in `textureSpace`, as a pattern's matrix. */
  readonly matrix: Matrix
  /** Past its start and end: `clamp` keeps the end colours, `repeat` starts again, `mirror` goes back. */
  readonly wrapMode: 'clamp' | 'repeat' | 'mirror'
}

/** A gradient from an inner circle out to an outer one (Canvas 2D's), as plain data that can't change. */
export interface RadialGradient {
  readonly kind: 'radialGradient'
  readonly center: readonly [number, number]
  readonly innerRadius: number
  readonly outerCenter: readonly [number, number]
  readonly outerRadius: number
  readonly colorStops: readonly ColorStop[]
  readonly textureSpace: TextureSpace
  /** Places the gradient's space (where its circles are) in `textureSpace`: an uneven scale makes them ellipses. */
  readonly matrix: Matrix
}

/**
 * How a pattern repeats: both ways, across only, down only, or not at all
 * (the texture's edge pixels then stretch past it, as a texture that
 * doesn't wrap is read).
 */
export type Repetition = 'repeat' | 'repeat-x' | 'repeat-y' | 'no-repeat'

/** What a pattern's texture must say: how it was made to wrap, across (`wrapS`) and down (`wrapT`), as cable's textures say. */
export interface PatternTexture extends TextureLike {
  readonly wrapS: string
  readonly wrapT: string
}

/**
 * A texture repeated over a shape, placed by `matrix` in `textureSpace`
 * as a texture fill is, as plain data that can't change.
 */
export interface Pattern {
  readonly kind: 'pattern'
  readonly texture: PatternTexture
  readonly repetition: Repetition
  readonly matrix: Matrix
  readonly textureSpace: TextureSpace
}

/**
 * A texture over a shape, placed by `matrix` (`[a, b, c, d, tx, ty]`, as
 * a node's own) and multiplied by `color` (white by default). In
 * `textureSpace` `local`, the default as Pixi's, the texture is
 * stretched over the shape's box (a stroke's grown by its width on every
 * side) and `matrix` places it in that box's 0 to 1; in `global` it is
 * one texture pixel per node pixel and `matrix` goes from the texture's
 * pixels to the node's. Past its edges it is read as it was made to wrap.
 */
export interface TextureFill {
  readonly texture: TextureLike
  readonly matrix?: Matrix
  readonly color?: ColorSource
  readonly textureSpace?: TextureSpace
}

/** What `fill` and `stroke` paint with: a colour, a gradient, a pattern, or a texture. */
export type FillStyle =
  ColorSource | LinearGradient | RadialGradient | Pattern | TextureFill

/** What a fill or stroke keeps of a style that isn't a colour alone: a gradient, a pattern, or a texture and its placing. */
export type Paint =
  | LinearGradient
  | RadialGradient
  | Pattern
  | {
      readonly kind: 'texture'
      readonly texture: TextureLike
      readonly matrix: Matrix
      readonly textureSpace: TextureSpace
    }

/**
 * A gradient along the line from `start` to `end`, for `fill` and
 * `stroke`. Its points are in its own space, which `matrix`
 * (`[a, b, c, d, tx, ty]`, no change by default) places in
 * `textureSpace` as a pattern's matrix does: a point (x, y) of it lands
 * at (a·x + c·y + tx, b·x + d·y + ty), in the shape's box's 0 to 1
 * (`local`, the default) or in the node's pixels (`global`). The
 * stripes stay square to the line in its own space: a stretch or a
 * slant leans them with it. Frozen: changing it throws, so a renderer
 * can keep the picture it paints of it. A new one each frame to move it
 * costs no new picture; each new set of stops is one a renderer keeps
 * until it ends.
 *
 *   const sky = linearGradient({ start: [0, 0], end: [0, 1], colorStops: [{ offset: 0, color: 'navy' }, { offset: 1, color: 'orange' }] })
 *   rect(g, 0, 0, 800, 300); fill(g, sky)
 */
export function linearGradient(options: {
  readonly start: readonly [number, number]
  readonly end: readonly [number, number]
  readonly colorStops: readonly ColorStop[]
  readonly textureSpace?: TextureSpace
  readonly matrix?: Matrix
  readonly wrapMode?: 'clamp' | 'repeat' | 'mirror'
}): LinearGradient {
  const { start, end, matrix = IDENTITY } = options
  if (start[0] === end[0] && start[1] === end[1])
    throw new Error(
      `island: linearGradient: start and end are both [${start}]; a gradient needs a line to run along`,
    )
  checkPlacing(matrix, 'linearGradient')
  return Object.freeze({
    kind: 'linearGradient',
    start: Object.freeze([start[0], start[1]] as const),
    end: Object.freeze([end[0], end[1]] as const),
    colorStops: frozenStops(options.colorStops, 'linearGradient'),
    textureSpace: options.textureSpace ?? 'local',
    matrix: Object.freeze([...matrix] as const),
    wrapMode: options.wrapMode ?? 'clamp',
  })
}

/**
 * A gradient from the circle at `center` out to the one at
 * `outerCenter`, for `fill` and `stroke`; the inner circle lies inside
 * the outer one. Its circles are in its own space, placed by `matrix`
 * as `linearGradient`'s: over a local box that isn't square, or under
 * an uneven scale, they are ellipses. Frozen, as `linearGradient`'s.
 *
 *   const glow = radialGradient({ center: [0.5, 0.5], innerRadius: 0, outerCenter: [0.5, 0.5], outerRadius: 0.5, colorStops })
 */
export function radialGradient(options: {
  readonly center: readonly [number, number]
  readonly innerRadius: number
  readonly outerCenter: readonly [number, number]
  readonly outerRadius: number
  readonly colorStops: readonly ColorStop[]
  readonly textureSpace?: TextureSpace
  readonly matrix?: Matrix
}): RadialGradient {
  const { center, innerRadius, outerCenter, outerRadius } = options
  const { matrix = IDENTITY } = options
  const apart = Math.hypot(
    center[0] - outerCenter[0],
    center[1] - outerCenter[1],
  )
  if (
    !(outerRadius > 0) ||
    innerRadius < 0 ||
    apart + innerRadius > outerRadius
  )
    throw new Error(
      'island: radialGradient: the inner circle must lie inside the outer one, whose radius is above 0',
    )
  checkPlacing(matrix, 'radialGradient')
  return Object.freeze({
    kind: 'radialGradient',
    center: Object.freeze([center[0], center[1]] as const),
    innerRadius,
    outerCenter: Object.freeze([outerCenter[0], outerCenter[1]] as const),
    outerRadius,
    colorStops: frozenStops(options.colorStops, 'radialGradient'),
    textureSpace: options.textureSpace ?? 'local',
    matrix: Object.freeze([...matrix] as const),
  })
}

/** Each axis's wrap a repetition needs, across then down. */
const WRAPS: Record<Repetition, readonly [string, string]> = {
  repeat: ['repeat', 'repeat'],
  'repeat-x': ['repeat', 'clamp'],
  'repeat-y': ['clamp', 'repeat'],
  'no-repeat': ['clamp', 'clamp'],
}

/**
 * A texture repeated over a shape, for `fill` and `stroke`. The texture
 * must have been made to wrap as `repetition` says (with cable: `wrapS`
 * across, `wrapT` down): island reads a texture as it was made, and
 * says so when the two differ. `textureSpace` is `global` by default, as
 * Pixi's `FillPattern`: one texture pixel per node pixel; `matrix` places
 * it as a texture fill's does (Pixi's `setTransform`, given here once).
 * Frozen, as a gradient.
 *
 *   const stripes = cable.texture(gpu, image, { wrapS: 'repeat' })
 *   roundRect(g, 0, 0, 120, 12, 6); fill(g, pattern(stripes, { repetition: 'repeat-x' }))
 */
export function pattern(
  texture: PatternTexture,
  options: {
    readonly repetition: Repetition
    readonly matrix?: Matrix
    readonly textureSpace?: TextureSpace
  },
): Pattern {
  const { repetition, matrix = IDENTITY, textureSpace = 'global' } = options
  checkPlacing(matrix, 'pattern')
  const [s, t] = WRAPS[repetition]
  if (texture.wrapS !== s || texture.wrapT !== t)
    throw new Error(
      `island: pattern: '${repetition}' needs a texture made with wrapS: '${s}' and wrapT: '${t}'; this one has '${texture.wrapS}' and '${texture.wrapT}'`,
    )
  return Object.freeze({
    kind: 'pattern',
    texture,
    repetition,
    matrix: Object.freeze([...matrix] as const),
    textureSpace,
  })
}

/**
 * Throws unless a paint's `matrix` can be undone: each point of the
 * shape finds its place in the gradient or texture through its inverse,
 * which a flat matrix, or one not all numbers, hasn't.
 */
export function checkPlacing(matrix: Matrix, use: string): void {
  const [a, b, c, d] = matrix
  if (matrix.every(Number.isFinite) && a * d - b * c !== 0) return
  throw new Error(
    `island: ${use}: its matrix [${matrix}] squashes it flat or holds no number, so no point finds its place in it; give it one with area (a, b, c, d where a × d ≠ b × c)`,
  )
}

/** The stops copied and frozen, each offset checked: a gradient can't change after it's made. */
function frozenStops(
  stops: readonly ColorStop[],
  name: string,
): readonly ColorStop[] {
  if (stops.length === 0)
    throw new Error(
      `island: ${name}: colorStops is empty; give it at least one`,
    )
  return Object.freeze(
    stops.map(({ offset, color }) => {
      if (!(offset >= 0 && offset <= 1))
        throw new RangeError(
          `island: ${name}: a stop's offset is ${offset}; it's from 0 to 1`,
        )
      const kept = Array.isArray(color) ? Object.freeze([...color]) : color
      return Object.freeze({ offset, color: kept as ColorSource })
    }),
  )
}

/** A gradient's picture: 256 pixels along a linear one, 256 × 256 over a radial one's outer circle's square. */
export const GRADIENT_SIZE = 256

/**
 * Where a radial gradient's inner circle is painted in its picture, whose
 * square its outer circle fills: `[x, y, radius]` in the picture's pixels.
 * With the outer circle's colours, it is all the picture depends on: a
 * gradient moved, turned or grown paints the same one. Rounded to 1/64 of
 * a pixel, finer than a 256-pixel picture shows, so the same circle moved
 * by numbers that aren't round lands on the same values.
 */
export function innerCircleOf(
  gradient: RadialGradient,
): readonly [number, number, number] {
  // the outer circle's square, from the gradient's space onto the picture
  const { center, innerRadius, outerCenter, outerRadius } = gradient
  const scale = GRADIENT_SIZE / (2 * outerRadius)
  const sixtyFourths = (x: number) => Math.round(x * 64) / 64
  const at = (x: number, origin: number) =>
    sixtyFourths((x - origin + outerRadius) * scale)
  return [
    at(center[0], outerCenter[0]),
    at(center[1], outerCenter[1]),
    sixtyFourths(innerRadius * scale),
  ]
}

/** A gradient painted on a small canvas, in a worker too (as text is): the picture its fills read. */
export function gradientPicture(
  gradient: LinearGradient | RadialGradient,
): OffscreenCanvas | HTMLCanvasElement {
  const side = GRADIENT_SIZE
  const linear = gradient.kind === 'linearGradient'
  const ctx = context2d(side, linear ? 1 : side)
  let painted: CanvasGradient
  if (linear) painted = ctx.createLinearGradient(0, 0, side, 0)
  else {
    const [x, y, radius] = innerCircleOf(gradient)
    painted = ctx.createRadialGradient(
      x,
      y,
      radius,
      side / 2,
      side / 2,
      side / 2,
    )
  }
  for (const { offset, color } of gradient.colorStops)
    painted.addColorStop(offset, canvasColor(color))
  ctx.fillStyle = painted
  ctx.fillRect(0, 0, side, linear ? 1 : side)
  return ctx.canvas
}

/**
 * Where each point of a shape's triangles (`[x0, y0, …]` in the node's
 * pixels) reads its paint's picture, 0 to 1. Each paint is placed by its
 * matrix; then a linear gradient's picture is one row along it, a radial
 * one's covers its outer circle's square, and a texture is its own. A
 * `local` paint spans `box` (`[left, top, width, height]`), the shape's.
 */
export function uvsOf(
  positions: readonly number[],
  paint: Paint,
  box: readonly [number, number, number, number],
): number[] {
  const uvs = new Array<number>(positions.length)
  // the paint's space: the shape's box as 0 to 1 (local), or the node's pixels as they are
  const local = paint.textureSpace === 'local'
  const [left, top] = local ? box : [0, 0]
  const width = local ? box[2] || 1 : 1 // a flat shape has no area to paint
  const height = local ? box[3] || 1 : 1
  // the paint's matrix places it in that space: going back finds where in the gradient or the texture
  const back = inverse(paint.matrix)
  for (let i = 0; i < positions.length; i += 2) {
    const [x, y] = apply(
      back,
      (positions[i]! - left) / width,
      (positions[i + 1]! - top) / height,
    )
    if (paint.kind === 'pattern' || paint.kind === 'texture') {
      // a local texture's space is already 0 to 1 over it; a global one's is its pixels
      const [across, down] = local
        ? [1, 1]
        : [paint.texture.width, paint.texture.height]
      uvs[i] = x / across
      uvs[i + 1] = y / down
    } else if (paint.kind === 'linearGradient') {
      // how far along the line from start to end, as 0 to 1; one row, read in its middle
      const [sx, sy] = paint.start
      const [dx, dy] = [paint.end[0] - sx, paint.end[1] - sy]
      uvs[i] = ((x - sx) * dx + (y - sy) * dy) / (dx * dx + dy * dy)
      uvs[i + 1] = 0.5
    } else {
      // where in the outer circle's square
      const [cx, cy] = paint.outerCenter
      const side = 2 * paint.outerRadius
      uvs[i] = (x - cx + paint.outerRadius) / side
      uvs[i + 1] = (y - cy + paint.outerRadius) / side
    }
  }
  return uvs
}
