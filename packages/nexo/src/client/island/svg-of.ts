import { straight } from '../color/css'
import type { TextureLike } from '../line/nodes'
import { localBoundsOf } from './bounds'
import type { Paint } from './fills'
import type { Color, Drawn, Graphics, SmoothGraphics } from './graphics'
import { times, type Matrix } from './matrix'
import { edgesMeet } from './vector/crossing'
import { crossedShapes, fillGroups, holesInside } from './vector/fill'
import { boxOf, ownTolerance } from './vector/mesh'
import { flatten, sweepOf, type Command, type Contour } from './vector/path'

/**
 * A graphics node's shapes as the text of an SVG file, as Pixi's
 * `graphicsContextToSvg`: a `<path>` for each shape it filled or stroked,
 * its holes cut out (`fill-rule="evenodd"`), gradients and textures in
 * `<defs>`, and a `viewBox` round what it covers (`localBoundsOf`), so
 * `svg()` reads it back where it was, moved by the box's corner. Numbers
 * are written with `precision` decimals (2 by default).
 *
 * Each shape of a path (each run from a move, a `rect`, a `circle`…) is a
 * `<path>` of its own: a `local` paint spans each one's box, as island
 * draws it, and the paint is placed in the file's units
 * (`userSpaceOnUse`) by a `gradientTransform` or `patternTransform`, so
 * a browser paints what island does. A texture (a texture fill, a
 * pattern, `image`) is written as a `<pattern>` with an `<image>` whose
 * `href` is `href(texture)`: a texture keeps no address of its own, so
 * one drawn with no `href` throws, naming it. A pattern that doesn't
 * repeat both ways throws too: an SVG pattern always does. A `pixelLine`
 * is a stroke one pixel wide that doesn't scale
 * (`vector-effect="non-scaling-stroke"`).
 *
 *   const text = svgOf(g, { precision: 3, href: (t) => urls.get(t)! })
 */
export function svgOf(
  g: Graphics | SmoothGraphics,
  options: {
    readonly precision?: number
    readonly href?: (texture: TextureLike) => string
  } = {},
): string {
  const { precision = 2, href } = options
  if (!(Number.isInteger(precision) && precision >= 0 && precision <= 20))
    throw new Error(
      `island: svgOf takes a precision from 0 to 20 decimals, not ${precision}`,
    )
  const n = (value: number) => String(Number(value.toFixed(precision)))
  const tolerance = ownTolerance(g, 1, 0.25)
  const defs: string[] = []
  const elements: string[] = []
  for (const drawn of g.drawn) {
    if (drawn.kind === 'stroke') {
      for (const run of runsOf(drawn.path, tolerance)) {
        const box = paintBox(drawn, [run.contour])
        const paint = paintOf(drawn, box, defs, { n, href, id: defs.length })
        elements.push(
          `<path d="${dOf(run.commands, n)}" fill="none" stroke="${paint.ref}"${paint.opacity('stroke')}${strokeAttributes(drawn, n)}${paint.filter}/>`,
        )
      }
      continue
    }
    for (const { runs, d, evenOdd } of fillPaths(drawn, tolerance, n)) {
      const box = paintBox(drawn, runs)
      const paint = paintOf(drawn, box, defs, { n, href, id: defs.length })
      elements.push(
        `<path d="${d}" fill="${paint.ref}"${paint.opacity('fill')}${evenOdd ? ' fill-rule="evenodd"' : ''}${paint.filter}/>`,
      )
    }
  }
  const { x, y, width, height } = localBoundsOf(g)
  const view = [x, y, width, height].map(n).join(' ')
  const block = defs.length > 0 ? `<defs>${defs.join('')}</defs>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" viewBox="${view}">${block}${elements.join('')}</svg>`
}

/** One shape of a path: its commands, starting with a move, and its outline as island fills it. */
interface Run {
  readonly commands: Command[]
  readonly contour: Contour
}

/**
 * The path's shapes, split as island splits them (`flatten`): a move
 * starts one, a close ends it (what follows starts where it closed), an
 * ellipse is one of its own. A shape of a single point is left out, as
 * island draws nothing for it.
 */
function runsOf(path: readonly Command[], tolerance: number): Run[] {
  const runs: Command[][] = []
  let open: Command[] | null = null
  let at: [number, number] | null = null // where the pen is
  let began: [number, number] | null = null // where the open run began
  for (const command of path) {
    if (command.op === 'close') {
      // what follows starts where this run began, as Canvas 2D
      open?.push(command)
      open = null
      at = began
      continue
    }
    if (command.op === 'move' || command.op === 'ellipse') {
      open = command.op === 'move' ? [command] : null
      runs.push(open ?? [command])
      began = command.op === 'move' ? [command.x, command.y] : began
    } else {
      if (!open) {
        // continues from where the pen is: after a close, where that run began
        open = at ? [{ op: 'move', x: at[0], y: at[1] }] : []
        runs.push(open)
        began = at
      }
      open.push(command)
    }
    at = penAfter(command, at)
  }
  return runs.flatMap((commands) => {
    const [contour] = flatten(commands, tolerance)
    return contour ? [{ commands: started(commands), contour }] : []
  })
}

/** Where the pen is after `command`. */
function penAfter(
  command: Command,
  at: [number, number] | null,
): [number, number] | null {
  if (command.op === 'close' || command.op === 'ellipse') return at
  if (command.op !== 'arc') return [command.x, command.y]
  const end = command.start + sweepOf(command)
  return [
    command.x + command.radius * Math.cos(end),
    command.y + command.radius * Math.sin(end),
  ]
}

/** A run that begins with a segment, as Canvas 2D starts it: at the segment's own first point. */
function started(commands: Command[]): Command[] {
  const first = commands[0]
  if (!first || first.op === 'move' || first.op === 'ellipse') return commands
  const [x, y] =
    first.op === 'arc'
      ? [
          first.x + first.radius * Math.cos(first.start),
          first.y + first.radius * Math.sin(first.start),
        ]
      : first.op === 'line'
        ? [first.x, first.y]
        : first.op === 'quadratic'
          ? [first.cx, first.cy]
          : first.op === 'bezier'
            ? [first.c1x, first.c1y]
            : [0, 0]
  return [{ op: 'move', x, y }, ...commands]
}

/**
 * A fill as the paths a browser fills as island does: a `<path>` for each
 * group of shapes that overlap (`fillGroups`), its contours (the runs
 * it covers) and its data. Written as drawn, curves and all, with the
 * fill's rule, where that is the same picture: a shape alone that
 * doesn't cross itself, with its holes cut even-odd; shapes with no hole
 * cut among them. Otherwise, as the outlines island fills, cut where they
 * cross, and their holes, as straight runs, even-odd.
 */
function fillPaths(
  drawn: Extract<Drawn, { kind: 'fill' }>,
  tolerance: number,
  n: (v: number) => string,
): { runs: Contour[]; d: string; evenOdd: boolean }[] {
  const runs = runsOf(drawn.path, tolerance)
  const cuts = drawn.holes.flatMap((h) => runsOf(h, tolerance))
  const groups = fillGroups(
    runs.map((r) => r.contour.points),
    cuts.map((h) => h.contour.points),
    drawn.rule,
  )
  return groups.map(({ members, pieces }) => {
    const own = members.map((i) => runs[i]!)
    const contours = own.map((r) => r.contour)
    const outline = own.length === 1 ? own[0]!.contour.points : null
    // a shape alone that doesn't cross itself: its holes cut even-odd
    if (outline && !meetsItself(outline)) {
      const cut = cuts.filter(
        (h) => holesInside(outline, [h.contour.points]).length > 0,
      )
      return {
        runs: contours,
        d: [...own, ...cut].map((r) => dOf(r.commands, n)).join(''),
        evenOdd: cut.length > 0 || drawn.rule === 'evenodd',
      }
    }
    // shapes that meet with nothing cut among them: the browser reads them by the fill's rule as island does
    const [left, top, width, height] = boxOf(contours)
    const reaches = (h: Run) => {
      const [l, t, w, hh] = boxOf([h.contour])
      return (
        l <= left + width && left <= l + w && t <= top + height && top <= t + hh
      )
    }
    if (!cuts.some(reaches))
      return {
        runs: contours,
        d: own.map((r) => dOf(r.commands, n)).join(''),
        evenOdd: drawn.rule === 'evenodd',
      }
    const filled = outline
      ? crossedShapes(outline, pieces[0]!.holes, drawn.rule)
      : pieces
    const rings = filled.flatMap((p) => [p.outline, ...p.holes])
    return {
      runs: contours,
      d: rings.map((r) => ringData(r, n)).join(''),
      evenOdd: true,
    }
  })
}

/** Whether a contour crosses or touches itself. */
function meetsItself(flat: readonly number[]): boolean {
  const ring: [number, number][] = []
  for (let i = 0; i + 1 < flat.length; i += 2)
    ring.push([flat[i]!, flat[i + 1]!])
  return edgesMeet([ring])
}

/** A ring of points as SVG path data: a move, lines, and back. */
function ringData(flat: readonly number[], n: (v: number) => string): string {
  let d = `M${n(flat[0]!)} ${n(flat[1]!)}`
  for (let i = 2; i + 1 < flat.length; i += 2)
    d += `L${n(flat[i]!)} ${n(flat[i + 1]!)}`
  return `${d}Z`
}

/** A run as SVG path data. */
function dOf(commands: readonly Command[], n: (v: number) => string): string {
  const parts: string[] = []
  for (const c of commands) {
    if (c.op === 'move') parts.push(`M${n(c.x)} ${n(c.y)}`)
    else if (c.op === 'line') parts.push(`L${n(c.x)} ${n(c.y)}`)
    else if (c.op === 'quadratic')
      parts.push(`Q${n(c.cx)} ${n(c.cy)} ${n(c.x)} ${n(c.y)}`)
    else if (c.op === 'bezier')
      parts.push(
        `C${n(c.c1x)} ${n(c.c1y)} ${n(c.c2x)} ${n(c.c2y)} ${n(c.x)} ${n(c.y)}`,
      )
    else if (c.op === 'close') parts.push('Z')
    else if (c.op === 'ellipse') {
      // two half turns, an SVG arc can't be a whole one
      const [rx, ry] = [n(c.rx), n(c.ry)]
      parts.push(
        `M${n(c.x + c.rx)} ${n(c.y)}A${rx} ${ry} 0 1 1 ${n(c.x - c.rx)} ${n(c.y)}A${rx} ${ry} 0 1 1 ${n(c.x + c.rx)} ${n(c.y)}Z`,
      )
    } else {
      // a line to where the arc starts, then the arc in at most half turns
      const sweep = sweepOf(c)
      const at = (angle: number) =>
        `${n(c.x + c.radius * Math.cos(angle))} ${n(c.y + c.radius * Math.sin(angle))}`
      parts.push(`L${at(c.start)}`)
      const halves = Math.ceil(Math.abs(sweep) / Math.PI - 1e-9) || 1
      const r = n(c.radius)
      for (let i = 1; i <= halves; i++) {
        const step = sweep / halves
        const large = Math.abs(step) > Math.PI ? 1 : 0
        const clockwise = sweep > 0 ? 1 : 0
        parts.push(
          `A${r} ${r} 0 ${large} ${clockwise} ${at(c.start + step * i)}`,
        )
      }
    }
  }
  return parts.join('')
}

/** The box a `local` paint spans for this shape: a stroke's grown by its width on every side, as island's. */
function paintBox(
  drawn: Drawn,
  contours: readonly Contour[],
): [number, number, number, number] {
  const [left, top, width, height] = boxOf(contours)
  const w =
    drawn.kind === 'stroke' && !drawn.style.pixelLine ? drawn.style.width : 0
  return [left - w, top - w, width + 2 * w, height + 2 * w]
}

interface Written {
  /** What `fill` or `stroke` says: a colour, or `url(#…)`. */
  readonly ref: string
  /** `fill-opacity` or `stroke-opacity`, when below 1. */
  opacity(use: 'fill' | 'stroke'): string
  /** A filter multiplying a texture by its colour, when not white. */
  readonly filter: string
}

/** The shape's paint, its gradient or pattern added to `defs`. */
function paintOf(
  drawn: Drawn,
  box: readonly [number, number, number, number],
  defs: string[],
  context: {
    readonly n: (v: number) => string
    readonly href?: (texture: TextureLike) => string
    readonly id: number
  },
): Written {
  const { n } = context
  const none = () => ''
  if (!drawn.paint) {
    const [r, g, b, a] = unpremultiplied(drawn.color)
    return {
      ref: hex(r, g, b),
      opacity: (use) => (a < 1 ? ` ${use}-opacity="${n(a)}"` : ''),
      filter: '',
    }
  }
  const id = `nexo-paint-${context.id}`
  const place = placing(drawn.paint, box)
  if (
    drawn.paint.kind === 'linearGradient' ||
    drawn.paint.kind === 'radialGradient'
  ) {
    defs.push(gradientOf(drawn.paint, id, place, n))
    return { ref: `url(#${id})`, opacity: none, filter: '' }
  }
  const paint = drawn.paint
  if (paint.kind === 'pattern' && paint.repetition !== 'repeat')
    throw new Error(
      `island: svgOf: a pattern repeating ${paint.repetition} can't be written: an SVG pattern repeats both ways`,
    )
  if (!context.href)
    throw new Error(
      `island: svgOf: a ${paint.kind === 'pattern' ? 'pattern' : 'texture fill'} of a ${paint.texture.width} × ${paint.texture.height} texture has no address to write; pass href, which gives each texture's`,
    )
  // its size in scene pixels, over its resolution, as it is drawn
  const resolution = paint.texture.resolution ?? 1
  const width = paint.texture.width / resolution
  const height = paint.texture.height / resolution
  // a local texture or pattern spans 0 to 1 of its box: one of its pixels is 1 / its size of it
  const own: Matrix =
    paint.textureSpace === 'local'
      ? [1 / width, 0, 0, 1 / height, 0, 0]
      : [1, 0, 0, 1, 0, 0]
  const transform = times(place, own).map(n).join(' ')
  defs.push(
    `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${width}" height="${height}" patternTransform="matrix(${transform})"><image href="${escaped(context.href(paint.texture))}" width="${width}" height="${height}" preserveAspectRatio="none"/></pattern>`,
  )
  const [r, g, b, a] = unpremultiplied(drawn.color)
  const tinted = r < 1 || g < 1 || b < 1 || a < 1
  if (tinted)
    defs.push(
      `<filter id="${id}-tint" filterUnits="userSpaceOnUse" x="${n(box[0])}" y="${n(box[1])}" width="${n(box[2])}" height="${n(box[3])}"><feColorMatrix type="matrix" values="${[r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, a, 0].map(n).join(' ')}"/></filter>`,
    )
  return {
    ref: `url(#${id})`,
    opacity: none,
    filter: tinted ? ` filter="url(#${id}-tint)"` : '',
  }
}

/** Where a paint's own space lands in the file's units: through its matrix, then over the box (local). */
function placing(
  paint: Paint,
  box: readonly [number, number, number, number],
): Matrix {
  const [left, top, width, height] = box
  const over: Matrix =
    paint.textureSpace === 'local'
      ? [width || 1, 0, 0, height || 1, left, top]
      : [1, 0, 0, 1, 0, 0]
  return times(over, paint.matrix)
}

/** A gradient's element, its points in its own space, placed by `place`. */
function gradientOf(
  paint: Extract<Paint, { kind: 'linearGradient' | 'radialGradient' }>,
  id: string,
  place: Matrix,
  n: (v: number) => string,
): string {
  const spread = { clamp: 'pad', repeat: 'repeat', mirror: 'reflect' }[
    paint.wrapMode
  ]
  const common = `id="${id}" gradientUnits="userSpaceOnUse" gradientTransform="matrix(${place.map(n).join(' ')})" spreadMethod="${spread}"`
  const stops = paint.colorStops
    .map(({ offset, color }) => {
      const [r, g, b, a] = straight(color, 'island')
      const opacity = a < 1 ? ` stop-opacity="${n(a)}"` : ''
      return `<stop offset="${n(offset)}" stop-color="${hex(r, g, b)}"${opacity}/>`
    })
    .join('')
  if (paint.kind === 'linearGradient') {
    const [[x1, y1], [x2, y2]] = [paint.start, paint.end]
    return `<linearGradient ${common} x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}">${stops}</linearGradient>`
  }
  const [fx, fy] = paint.center
  const [cx, cy] = paint.outerCenter
  return `<radialGradient ${common} cx="${n(cx)}" cy="${n(cy)}" r="${n(paint.outerRadius)}" fx="${n(fx)}" fy="${n(fy)}" fr="${n(paint.innerRadius)}">${stops}</radialGradient>`
}

/** A stroke's width, joins, caps and miter limit, as SVG writes them (its defaults are a miter limit of 4, island's 10). */
function strokeAttributes(
  drawn: Extract<Drawn, { kind: 'stroke' }>,
  n: (v: number) => string,
): string {
  const style = drawn.style
  if (style.pixelLine)
    return ' stroke-width="1" vector-effect="non-scaling-stroke"'
  const join = style.join ?? 'miter'
  const cap = style.cap ?? 'butt'
  return [
    ` stroke-width="${n(Math.abs(style.width))}"`,
    join !== 'miter' ? ` stroke-linejoin="${join}"` : '',
    cap !== 'butt' ? ` stroke-linecap="${cap}"` : '',
    join === 'miter' ? ` stroke-miterlimit="${n(style.miterLimit ?? 10)}"` : '',
  ].join('')
}

/** A kept colour (premultiplied) as it is: red, green and blue undone from its alpha. */
function unpremultiplied([r, g, b, a]: Color): [
  number,
  number,
  number,
  number,
] {
  return a > 0 ? [r / a, g / a, b / a, a] : [0, 0, 0, 0]
}

/** `#rrggbb` from 0 to 1 channels. */
function hex(r: number, g: number, b: number): string {
  const two = (c: number) =>
    Math.round(Math.min(1, Math.max(0, c)) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${two(r)}${two(g)}${two(b)}`
}

/** Text safe inside a double-quoted attribute. */
function escaped(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
}
