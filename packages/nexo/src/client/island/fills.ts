import type { ColorSource, TextureLike } from '../line/nodes'
import { apply, IDENTITY, inverse, times, type Matrix } from './matrix'
import { straight } from '../color/css'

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

/** A gradient from one circle to another (Canvas 2D's: a cone when neither holds the other), as plain data that can't change. */
export interface RadialGradient {
  readonly kind: 'radialGradient'
  /** The circle it starts from, at offset 0. */
  readonly center: readonly [number, number]
  readonly innerRadius: number
  /** The circle it ends at, at offset 1. */
  readonly outerCenter: readonly [number, number]
  readonly outerRadius: number
  readonly colorStops: readonly ColorStop[]
  readonly textureSpace: TextureSpace
  /** Places the gradient's space (where its circles are) in `textureSpace`: an uneven scale makes them ellipses. */
  readonly matrix: Matrix
  /** Past its end circle and inside its start one: `clamp` keeps the end colours, `repeat` starts again, `mirror` goes back. */
  readonly wrapMode: 'clamp' | 'repeat' | 'mirror'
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

/**
 * A colour and an alpha beside it, as Pixi's `{ color, alpha }`: the
 * alpha multiplies into the colour. A colour with an alpha of its own
 * takes none beside it: the alpha is written in one place.
 */
export interface ColorFill {
  readonly color: ColorSource
  /** From 0 to 1; the colour's own when left out. */
  readonly alpha?: number
}

/** What `fill` and `stroke` paint with: a colour (alone, or with an alpha beside it), a gradient, a pattern, or a texture. */
export type FillStyle =
  | ColorSource
  | ColorFill
  | LinearGradient
  | RadialGradient
  | Pattern
  | TextureFill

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
 * costs no new picture; each new set of stops paints a new one, and a
 * renderer keeps the 256 it used last.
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
 * A gradient from the circle at `center` (radius `innerRadius`, offset
 * 0) to the one at `outerCenter` (`outerRadius`, offset 1), for `fill`
 * and `stroke`, as Canvas 2D's `createRadialGradient`: each point takes
 * the colour of the largest circle between and beyond them that passes
 * through it. When one circle holds the other, that fills the plane;
 * when not, it is a cone touching both, and outside it nothing is
 * painted. Its circles are in its own space, placed by `matrix` as
 * `linearGradient`'s: over a local box that isn't square, or under an
 * uneven scale, they are ellipses. `wrapMode` as `linearGradient`'s.
 * Two equal circles make no gradient: it throws. Frozen, as
 * `linearGradient`'s.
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
  readonly wrapMode?: 'clamp' | 'repeat' | 'mirror'
}): RadialGradient {
  const { center, innerRadius, outerCenter, outerRadius } = options
  const { matrix = IDENTITY } = options
  const numbers = [...center, innerRadius, ...outerCenter, outerRadius]
  if (!numbers.every(Number.isFinite) || innerRadius < 0 || outerRadius < 0)
    throw new RangeError(
      `island: radialGradient: its circles are [${center}] radius ${innerRadius} and [${outerCenter}] radius ${outerRadius}; centres are numbers and radii 0 or more`,
    )
  const sameCentre =
    center[0] === outerCenter[0] && center[1] === outerCenter[1]
  if (sameCentre && innerRadius === outerRadius)
    throw new Error(
      `island: radialGradient: both circles are [${center}] radius ${innerRadius}; equal circles make no gradient (Canvas 2D paints nothing with them), so give them another centre or radius`,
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
    wrapMode: options.wrapMode ?? 'clamp',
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

/**
 * Pixels in a gradient's strip: its colours from offset 0 to 1, read
 * between two of them, so a stop lands within a thousandth of where
 * it is said to be.
 */
const STRIP_WIDTH = 1024

/**
 * A gradient's colours along a strip, as straight RGBA bytes: each pixel
 * the colour at its middle, worked out here rather than painted by a
 * canvas, so every browser and device, with a GPU or without, in a
 * worker too, gets the same strip, with no noise, its ends the first and
 * last stops. The rule is Canvas 2D's: stops sorted by offset (two at one
 * offset in the order given, a hard edge), colour and alpha mixed
 * straight, not premultiplied; before the first stop its colour, past
 * the last the last's. Every gradient with these stops, linear or
 * radial, wherever it is, reads this strip: where along it each pixel
 * is, the GPU works out.
 */
export function gradientStrip(
  colorStops: readonly ColorStop[],
): Uint8ClampedArray<ArrayBuffer> {
  const stops = colorStops
    .map(({ offset, color }) => ({ offset, rgba: straight(color, 'island') }))
    .sort((a, b) => a.offset - b.offset) // stable: two at one offset keep their order
  const pixels = new Uint8ClampedArray(STRIP_WIDTH * 4)
  let next = 0 // the first stop past the pixel's middle
  for (let i = 0; i < STRIP_WIDTH; i++) {
    const t = (i + 0.5) / STRIP_WIDTH
    while (next < stops.length && stops[next]!.offset <= t) next++
    const before = stops[Math.max(next - 1, 0)]!
    const after = stops[Math.min(next, stops.length - 1)]!
    const span = after.offset - before.offset
    const k =
      next === 0 || next === stops.length || span === 0
        ? 0
        : (t - before.offset) / span
    for (let c = 0; c < 4; c++)
      pixels[i * 4 + c] = Math.round(
        (before.rgba[c]! + (after.rgba[c]! - before.rgba[c]!) * k) * 255,
      )
  }
  return pixels
}

/**
 * Where a radial gradient is worked out: the space where its start
 * circle's centre is (0, 0) and its end circle's is (1, 0) (`radial`),
 * or, with one centre, where the larger radius is 1 (`concentric`); its radii
 * there (`r0` and `r0 + dr`), and the matrix from its own space into
 * that one. The cone and its circles keep their shape: only turned,
 * moved and scaled. Centres closer than a 32 768th of the larger radius
 * count as one: apart, so small a distance would grow every number past
 * what the GPU's floats hold (it moves the gradient by less than that).
 */
export function radialSpaceOf(gradient: RadialGradient): {
  readonly kind: 'radial' | 'concentric'
  readonly r0: number
  readonly dr: number
  readonly matrix: Matrix
} {
  const { center, innerRadius, outerCenter, outerRadius } = gradient
  const [x0, y0] = center
  const [dx, dy] = [outerCenter[0] - x0, outerCenter[1] - y0]
  const apart = Math.hypot(dx, dy)
  const larger = Math.max(innerRadius, outerRadius)
  const twoCentres = apart > larger / 32_768
  const scale = twoCentres ? 1 / apart : 1 / larger
  // turned so the end centre lies along x (with one centre, not turned), scaled, the start centre at 0
  const [cos, sin] = twoCentres ? [dx / apart, dy / apart] : [1, 0]
  const [a, b, c, e] = [cos * scale, -sin * scale, sin * scale, cos * scale]
  return {
    kind: twoCentres ? 'radial' : 'concentric',
    r0: innerRadius * scale,
    dr: (outerRadius - innerRadius) * scale,
    matrix: [a, b, c, e, -(a * x0 + c * y0), -(b * x0 + e * y0)],
  }
}

/**
 * A gradient's colours, pixel by pixel, worked out on the CPU as the GPU
 * works them out for graphics: placed by its matrix, `t` along its line
 * or its cone (`gradientT`), spread past its ends by its `wrapMode`, read
 * from its strip between the two nearest pixels' middles. `at` says where
 * a pixel's middle (x + 0.5, y + 0.5) is in the gradient's
 * `textureSpace`: 0 to 1 over its box (local), or pixels (global).
 * Straight RGBA bytes, `width × height`, top row first; transparent where
 * a radial gradient's cone passes no circle. What a text's gradient
 * paints with, once each time it is painted.
 */
export function gradientPixels(
  gradient: LinearGradient | RadialGradient,
  width: number,
  height: number,
  at: (x: number, y: number) => readonly [number, number],
): Uint8ClampedArray<ArrayBuffer> {
  const strip = gradientStrip(gradient.colorStops)
  const out = new Uint8ClampedArray(width * height * 4)
  const linear = gradient.kind === 'linearGradient'
  const space = linear ? null : radialSpaceOf(gradient)
  const back = space
    ? times(space.matrix, inverse(gradient.matrix))
    : inverse(gradient.matrix)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [u, v] = at(x + 0.5, y + 0.5)
      const [gx, gy] = apply(back, u, v)
      let t: number | null
      if (linear) {
        // how far along the line from start to end, as uvsOf says
        const [sx, sy] = gradient.start
        const [dx, dy] = [gradient.end[0] - sx, gradient.end[1] - sy]
        t = ((gx - sx) * dx + (gy - sy) * dy) / (dx * dx + dy * dy)
      } else t = gradientT(space!, gx, gy)
      if (t === null) continue // no circle passes: transparent
      const along = spread(t, gradient.wrapMode)
      // the strip read as a linear texture is: between the two pixels whose middles are nearest
      const position = Math.min(
        Math.max(along * STRIP_WIDTH - 0.5, 0),
        STRIP_WIDTH - 1,
      )
      const left = Math.floor(position)
      const right = Math.min(left + 1, STRIP_WIDTH - 1)
      const k = position - left
      const o = (y * width + x) * 4
      for (let c = 0; c < 4; c++)
        out[o + c] = strip[left * 4 + c]! * (1 - k) + strip[right * 4 + c]! * k
    }
  return out
}

/**
 * Where along a radial gradient's cone the point (x, y) of its own space
 * (`radialSpaceOf`) is: the t of the largest circle through it whose
 * radius is above 0, as Canvas 2D says and as the GPU's `gradientT`
 * works it out (the same steps, so both give one answer); `null` where
 * none passes.
 */
export function gradientT(
  space: {
    readonly kind: 'radial' | 'concentric'
    readonly r0: number
    readonly dr: number
  },
  x: number,
  y: number,
): number | null {
  const d = space.kind === 'radial' ? 1 : 0
  const { r0, dr } = space
  const a = d - dr * dr
  const b = x * d + r0 * dr
  const c = x * x + y * y - r0 * r0
  if (a === 0 || (d === 1 && Math.abs(a) < 1e-6)) {
    if (b === 0) return null
    const t = c / (2 * b)
    return r0 + t * dr <= 0 ? null : t
  }
  const disc = b * b - a * c
  if (disc < 0) return null
  const q = b + (b < 0 ? -Math.sqrt(disc) : Math.sqrt(disc))
  const one = q / a
  const other = q === 0 ? one : c / q
  let t = Math.max(one, other)
  if (r0 + t * dr <= 0) t = Math.min(one, other)
  return r0 + t * dr <= 0 ? null : t
}

/** `t` spread past 0 and 1 as the GPU spreads it: kept at the ends, started again, or gone back. */
function spread(t: number, wrapMode: 'clamp' | 'repeat' | 'mirror'): number {
  if (wrapMode === 'clamp') return Math.min(Math.max(t, 0), 1)
  if (wrapMode === 'repeat') return t - Math.floor(t)
  return 1 - Math.abs(t - 2 * Math.floor(t / 2) - 1)
}

/**
 * Where each point of a shape's triangles (`[x0, y0, …]` in the node's
 * pixels) is in its paint. Each paint is placed by its matrix; then a
 * linear gradient gives how far along its line, 0 to 1 (and 0.5: its
 * strip's middle row); a radial one, the point in the space it is worked
 * out in (`radialSpaceOf`); a texture, where in it, 0 to 1. A `local`
 * paint spans `rect` (`[x, y, width, height]`), the shape's.
 */
export function uvsOf(
  positions: readonly number[],
  paint: Paint,
  rect: readonly [number, number, number, number],
): number[] {
  const uvs = new Array<number>(positions.length)
  // the paint's space: the shape's rectangle as 0 to 1 (local), or the node's pixels as they are
  const local = paint.textureSpace === 'local'
  const [left, top] = local ? rect : [0, 0]
  const width = local ? rect[2] || 1 : 1 // a flat shape has no area to paint
  const height = local ? rect[3] || 1 : 1
  // the paint's matrix places it in that space: going back finds where in the gradient or the texture, and a radial one goes on into its own space
  const back =
    paint.kind === 'radialGradient'
      ? times(radialSpaceOf(paint).matrix, inverse(paint.matrix))
      : inverse(paint.matrix)
  for (let i = 0; i < positions.length; i += 2) {
    const [x, y] = apply(
      back,
      (positions[i]! - left) / width,
      (positions[i + 1]! - top) / height,
    )
    if (paint.kind === 'pattern' || paint.kind === 'texture') {
      // a local texture's space is already 0 to 1 over it; a global one's is its pixels, over its resolution
      const r = paint.texture.resolution ?? 1
      const [across, down] = local
        ? [1, 1]
        : [paint.texture.width / r, paint.texture.height / r]
      uvs[i] = x / across
      uvs[i + 1] = y / down
    } else if (paint.kind === 'linearGradient') {
      // how far along the line from start to end, as 0 to 1; one row, read in its middle
      const [sx, sy] = paint.start
      const [dx, dy] = [paint.end[0] - sx, paint.end[1] - sy]
      uvs[i] = ((x - sx) * dx + (y - sy) * dy) / (dx * dx + dy * dy)
      uvs[i + 1] = 0.5
    } else {
      uvs[i] = x
      uvs[i + 1] = y
    }
  }
  return uvs
}
