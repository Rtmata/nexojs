import { straight } from '../color/css'
import type { ColorSource } from '../line/nodes'
import {
  linearGradient,
  radialGradient,
  type ColorStop,
  type FillStyle,
} from './fills'
import {
  cut,
  ellipse,
  fill,
  graphics,
  poly,
  rect,
  roundRect,
  stroke,
  write,
  type Graphics,
  type SmoothGraphics,
} from './graphics'
import { apply, IDENTITY, scaleOf, times, type Matrix } from './matrix'
import { pathCommands } from './svg-path'
import { edgesCross, filledShapes, type FillRule } from './vector/crossing'
import { contains } from './vector/mesh'
import { flatten, sweepOf, type Command } from './vector/path'
import { strokeTriangles, type Cap, type Join } from './vector/stroke'

/** What an element and the groups around it say about how it is painted. */
interface Look {
  readonly fill: string
  readonly stroke: string
  readonly strokeWidth: number
  readonly fillOpacity: number
  readonly strokeOpacity: number
  readonly opacity: number
  readonly fillRule: string
  readonly strokeLinecap: string
  readonly strokeLinejoin: string
  readonly strokeMiterlimit: number
}

/** SVG's own: a black fill, no stroke, 1 wide, nonzero, butt ends, mitred corners up to 4 widths long. */
const SVG_LOOK: Look = {
  fillRule: 'nonzero',
  strokeLinecap: 'butt',
  strokeLinejoin: 'miter',
  strokeMiterlimit: 4,
  fill: 'black',
  stroke: 'none',
  strokeWidth: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
  opacity: 1,
}

const CAPS: readonly Cap[] = ['butt', 'round', 'square']
const JOINS: readonly Join[] = ['miter', 'round', 'bevel']

/** What draws nothing by itself: gradients are read through the `url(#…)` that names them. */
const QUIET = new Set([
  'defs',
  'title',
  'desc',
  'metadata',
  'style',
  'linearGradient',
  'radialGradient',
  'stop',
])

/**
 * An SVG file's shapes written and painted into `g`: `path`, `rect`,
 * `circle`, `ellipse`, `line`, `polygon` and `polyline`, inside `svg`
 * and `g`, with their fill, stroke, stroke width, ends, corners and
 * miter limit, opacities, and the linear and radial gradients they
 * name. A path's subpaths are filled together by its `fill-rule`, as a
 * browser fills them. Its `viewBox` is fitted into its `width` and
 * `height` as a browser fits it (`preserveAspectRatio` included), with
 * no clipping: shapes reaching
 * past it are reported. Each element's `transform` (`matrix`,
 * `translate`, `scale`, `rotate`, `skewX`, `skewY`) applies to it and
 * what it holds, inside the groups' and the viewBox. It reads the file
 * with the page's `DOMParser`, so it needs a page: in a worker it
 * throws, and `svgPath` reads a path's `d` there. What it can't draw
 * (text, an image) is reported and skipped; what
 * it draws otherwise than the file says (a `rect`'s `ry`, a
 * `stroke-linejoin` of `arcs` or `miter-clip`, a transform it can't
 * read) is reported too.
 *
 *   svg(logo, await (await fetch('/logo.svg')).text())
 */
export function svg(g: Graphics | SmoothGraphics, text: string): void {
  if (typeof DOMParser === 'undefined')
    throw new Error('island: svg needs a page: in a worker, use svgPath')
  const file = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = file.documentElement
  if (root.localName !== 'svg' || file.querySelector('parsererror'))
    throw new Error("island: svg: the text isn't an SVG file the page can read")
  const { view, viewport } = viewOf(root)
  let past = false // whether a shape reaches past the viewport, which a browser clips
  const gradients = new Map<string, FillStyle | null>() // by id, opacity, the matrix it goes through and the box it spans: each made once
  const paintOf = (
    paint: string,
    opacity: number,
    matrix: Matrix,
    shape: Command[][],
  ): FillStyle | null => {
    if (paint === 'none') return null
    const named = /^url\(\s*#([^)]+?)\s*\)/.exec(paint)
    if (!named) {
      if (opacity === 1) return paint
      const [r, g, b, a] = straight(paint, 'island')
      return [r, g, b, a * opacity]
    }
    // in its own units, its curves within a hundredth of a pixel as drawn (a shape squashed flat draws nothing: any tolerance does)
    const box = boxOf(shape, BOX_TOLERANCE / (scaleOf(matrix) || 1))
    const key = `${named[1]} ${opacity} ${matrix.join(' ')} ${box.join(' ')}`
    if (!gradients.has(key))
      gradients.set(key, gradientOf(file, named[1]!, opacity, matrix, box))
    return gradients.get(key)!
  }
  const visit = (element: Element, outer: Look, around: Matrix) => {
    const name = element.localName
    if (QUIET.has(name) || valueOf(element, 'display') === 'none') return
    // its own transform, applied before those of the groups around it
    let matrix = around
    const written = element.getAttribute('transform')
    if (written !== null && element === root)
      report(
        "the root <svg>'s transform isn't read (a browser turns it as CSS does, round the middle of its box); it is drawn without it",
      )
    else if (written !== null) {
      const own = transformOf(written)
      if (own === null)
        report(
          `<${name}>'s transform "${written}" isn't a transform list; it is drawn without it, as a browser does`,
        )
      else matrix = times(around, own)
    }
    const nestedView = ['viewBox', 'x', 'y'].some((a) =>
      element.hasAttribute(a),
    )
    if (name === 'svg' && element !== root && nestedView)
      return report(
        "an <svg> inside another has a viewBox or a place, which isn't read; it is skipped",
      )
    const look = lookOf(element, outer)
    if (name === 'svg' || name === 'g') {
      for (const child of element.children) visit(child, look, matrix)
      return
    }
    const read = shapeOf(element)
    if (!read) return report(`<${name}> isn't read; it is skipped`)
    const shape = read.map((commands) => placed(commands, matrix))
    // a gradient over the box spans the whole element as its own units have it, before its transform
    const filled =
      name === 'line'
        ? null
        : paintOf(look.fill, look.fillOpacity * look.opacity, matrix, read)
    if (filled !== null) {
      const rule = look.fillRule === 'evenodd' ? 'evenodd' : 'nonzero'
      for (const { outline, holes, by } of fillParts(shape, rule)) {
        // each region filled, those just inside it cut out of it
        write(g, ...outline)
        fill(g, filled, by)
        for (const hole of holes) {
          write(g, ...hole)
          cut(g)
        }
      }
    }
    const stroked = paintOf(
      look.stroke,
      look.strokeOpacity * look.opacity,
      matrix,
      read,
    )
    const width = look.strokeWidth * scaleOf(matrix) // an uneven stretch or a slant: the width scaled by the area's root
    // its ends and corners as stroke draws them; a value it has no word for is reported and drawn as SVG's default
    const cap = CAPS.find((c) => c === look.strokeLinecap)
    const join = JOINS.find((j) => j === look.strokeLinejoin)
    const miterLimit = look.strokeMiterlimit
    const line = {
      width,
      cap: cap ?? 'butt',
      join: join ?? 'miter',
      miterLimit: miterLimit >= 1 ? miterLimit : 4,
    }
    if (stroked !== null) {
      if (!cap)
        report(
          `a <${name}>'s stroke-linecap is ${look.strokeLinecap}; it's butt, round or square: its ends are drawn butt`,
        )
      if (!join)
        report(
          `a <${name}>'s stroke-linejoin is ${look.strokeLinejoin}, which isn't drawn; its corners are drawn miter`,
        )
      if (!(miterLimit >= 1))
        report(
          `a <${name}>'s stroke-miterlimit is ${look.strokeMiterlimit}; it's a number from 1: its corners are drawn with 4`,
        )
      write(g, ...shape.flat())
      stroke(g, { ...line, fill: stroked })
    }
    if (viewport && (filled !== null || stroked !== null)) {
      // what it covers (its stroke's own triangles, if stroked) against the viewport
      const [right, bottom] = viewport
      const covered = flatten(shape.flat(), 0.5).flatMap(
        ({ points, closed }) =>
          stroked === null
            ? points
            : [...points, ...strokeTriangles(points, closed, line, 0.5)],
      )
      for (let i = 0; i < covered.length; i += 2) {
        const [x, y] = [covered[i]!, covered[i + 1]!]
        if (x < 0 || y < 0 || x > right || y > bottom) past = true
      }
    }
  }
  visit(root, SVG_LOOK, view)
  if (past)
    report(
      `some shapes reach past the ${viewport![0]} × ${viewport![1]} viewport, which a browser clips; they are drawn whole`,
    )
}

/** How many numbers each transform function takes. */
const TRANSFORM_ARITY: Record<string, readonly number[]> = {
  matrix: [6],
  translate: [1, 2],
  scale: [1, 2],
  rotate: [1, 3],
  skewX: [1],
  skewY: [1],
}

/**
 * An SVG `transform` list as one matrix: `matrix`, `translate`, `scale`,
 * `rotate` (around a point too), `skewX` and `skewY`, angles in degrees,
 * separated by spaces or commas, the last one applied first as SVG says.
 * `null` for text that isn't such a list: a browser then ignores the
 * whole attribute.
 *
 *   transformOf('translate(10 0) scale(2)') // [2, 0, 0, 2, 10, 0]
 */
export function transformOf(text: string): Matrix | null {
  const number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g
  const call = /\s*(\w+)\s*\(([^)]*)\)\s*,?/y
  let matrix: Matrix = IDENTITY
  while (call.lastIndex < text.length) {
    const start = call.lastIndex
    const found = call.exec(text)
    if (!found) return text.slice(start).trim() === '' ? matrix : null
    const [, name = '', inside = ''] = found
    const n = (inside.match(number) ?? []).map(Number)
    const allNumbers = inside.replace(number, '').replace(/[\s,]/g, '') === ''
    if (!allNumbers || !TRANSFORM_ARITY[name]?.includes(n.length)) return null
    // this function's own matrix, angles in degrees
    const [first = 0, second, third = 0] = n
    const radians = (first * Math.PI) / 180
    const [cos, sin] = [Math.cos(radians), Math.sin(radians)]
    let step: Matrix
    switch (name) {
      case 'matrix':
        step = n as unknown as Matrix
        break
      case 'translate':
        step = [1, 0, 0, 1, first, second ?? 0]
        break
      case 'scale':
        step = [first, 0, 0, second ?? first, 0, 0]
        break
      case 'skewX':
        step = [1, 0, Math.tan(radians), 1, 0, 0]
        break
      case 'skewY':
        step = [1, Math.tan(radians), 0, 1, 0, 0]
        break
      default: {
        // rotate, around (cx, cy): there and back again round the turn
        const [cx, cy] = [second ?? 0, third]
        step = [
          cos,
          sin,
          -sin,
          cos,
          cx - cos * cx + sin * cy,
          cy - sin * cx - cos * cy,
        ]
      }
    }
    matrix = times(matrix, step)
  }
  return matrix
}

/**
 * The commands moved by `matrix`, from the file's units into the
 * drawing's. Lines and curves go through any matrix as they are. Under a
 * scale along the axes an ellipse stays one, and a circle's arc under an
 * even one; under anything else (a turn, a slant, a flip, an uneven scale
 * for an arc) they become Bézier curves first, which any matrix moves
 * exactly.
 */
function placed(commands: readonly Command[], matrix: Matrix): Command[] {
  const [a, b, c, d] = matrix
  const alongAxes = b === 0 && c === 0 && a > 0 && d > 0
  const curved = commands.flatMap((command): Command[] => {
    if (command.op === 'ellipse' && !alongAxes) {
      const { x, y, rx, ry } = command
      const round = beziersRound(x, y, rx, ry, 0, 2 * Math.PI)
      return [{ op: 'move', x: x + rx, y }, ...round, { op: 'close' }]
    }
    if (command.op === 'arc' && !(alongAxes && a === d)) {
      // Canvas's arc starts with a line to where it starts
      const { x, y, radius, start } = command
      const from = {
        x: x + radius * Math.cos(start),
        y: y + radius * Math.sin(start),
      }
      const round = beziersRound(x, y, radius, radius, start, sweepOf(command))
      return [{ op: 'line', ...from }, ...round]
    }
    return [command]
  })
  return curved.map((command) => {
    if (command.op === 'close') return command
    const [x, y] = apply(matrix, command.x, command.y)
    if (command.op === 'move' || command.op === 'line')
      return { ...command, x, y }
    if (command.op === 'ellipse')
      return { ...command, x, y, rx: command.rx * a, ry: command.ry * d }
    if (command.op === 'arc')
      return { ...command, x, y, radius: command.radius * a }
    if (command.op === 'quadratic') {
      const [cx, cy] = apply(matrix, command.cx, command.cy)
      return { ...command, cx, cy, x, y }
    }
    const [c1x, c1y] = apply(matrix, command.c1x, command.c1y)
    const [c2x, c2y] = apply(matrix, command.c2x, command.c2y)
    return { ...command, c1x, c1y, c2x, c2y, x, y }
  })
}

/**
 * Bézier curves along an ellipse round (x, y), from angle `start` turning
 * `sweep` radians, an eighth of a turn at most each: no farther from it
 * than four millionths of its radius.
 */
function beziersRound(
  x: number,
  y: number,
  rx: number,
  ry: number,
  start: number,
  sweep: number,
): Command[] {
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 4)))
  const step = sweep / count
  const k = (4 / 3) * Math.tan(step / 4) // how far the control points reach along the tangents
  return Array.from({ length: count }, (_, i): Command => {
    const [from, to] = [start + step * i, start + step * (i + 1)]
    const [cos0, sin0, cos1, sin1] = [
      Math.cos(from),
      Math.sin(from),
      Math.cos(to),
      Math.sin(to),
    ]
    return {
      op: 'bezier',
      c1x: x + rx * (cos0 - k * sin0),
      c1y: y + ry * (sin0 + k * cos0),
      c2x: x + rx * (cos1 + k * sin1),
      c2y: y + ry * (sin1 - k * cos1),
      x: x + rx * cos1,
      y: y + ry * sin1,
    }
  })
}

/** Markup is reported, not thrown: the rest of the file still draws. */
function report(what: string): void {
  reportError(new Error(`island: svg: ${what}`))
}

/**
 * The root's `viewBox` fitted into its `width` and `height` (the
 * viewBox's own size where they're missing or not plain numbers), as
 * `preserveAspectRatio` says (`xMidYMid meet` by default), and the
 * viewport's size: none when the file gives no size at all.
 */
function viewOf(root: Element): {
  view: Matrix
  viewport: [number, number] | null
} {
  const side = (name: string) => {
    const value = root.getAttribute(name)
    return value !== null && /^[\d.]+(px)?$/.test(value.trim())
      ? Number.parseFloat(value)
      : null
  }
  const box = (root.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (box.length !== 4 || box.some((n) => !Number.isFinite(n))) {
    const [width, height] = [side('width'), side('height')]
    const viewport: [number, number] | null =
      width === null || height === null ? null : [width, height]
    return { view: [1, 0, 0, 1, 0, 0], viewport }
  }
  const [minX, minY, boxWidth, boxHeight] = box as [
    number,
    number,
    number,
    number,
  ]
  const width = side('width') ?? boxWidth
  const height = side('height') ?? boxHeight
  const viewport: [number, number] = [width, height]
  const [fitX, fitY] = [width / boxWidth, height / boxHeight]
  const ratio = root.getAttribute('preserveAspectRatio') ?? 'xMidYMid meet'
  const [align = 'xMidYMid', meetOrSlice = 'meet'] = ratio.trim().split(/\s+/)
  if (align === 'none')
    return { view: [fitX, 0, 0, fitY, -minX * fitX, -minY * fitY], viewport }
  const scale =
    meetOrSlice === 'slice' ? Math.max(fitX, fitY) : Math.min(fitX, fitY)
  // the room left over, before (Min), shared (Mid) or after (Max)
  const share = (part: string) =>
    part === 'Min' ? 0 : part === 'Mid' ? 0.5 : 1
  const tx = (width - boxWidth * scale) * share(align.slice(1, 4))
  const ty = (height - boxHeight * scale) * share(align.slice(5, 8))
  const view: Matrix = [
    scale,
    0,
    0,
    scale,
    tx - minX * scale,
    ty - minY * scale,
  ]
  return { view, viewport }
}

/** A presentation value: from the element's `style` first, as CSS ranks it, then its attribute. */
function valueOf(element: Element, name: string): string | null {
  for (const declaration of (element.getAttribute('style') ?? '').split(';')) {
    const [key, value] = declaration.split(':').map((s) => s.trim())
    if (key === name && value) return value
  }
  return element.getAttribute(name)
}

/** The element's own look over its groups': fill, stroke and width are inherited, opacity multiplies. */
function lookOf(element: Element, outer: Look): Look {
  const number = (name: string, inherited: number) => {
    const value = valueOf(element, name)
    return value === null ? inherited : Number.parseFloat(value)
  }
  return {
    fill: valueOf(element, 'fill') ?? outer.fill,
    stroke: valueOf(element, 'stroke') ?? outer.stroke,
    strokeWidth: number('stroke-width', outer.strokeWidth),
    fillOpacity: number('fill-opacity', outer.fillOpacity),
    strokeOpacity: number('stroke-opacity', outer.strokeOpacity),
    opacity: outer.opacity * number('opacity', 1),
    fillRule: valueOf(element, 'fill-rule') ?? outer.fillRule,
    strokeLinecap: valueOf(element, 'stroke-linecap') ?? outer.strokeLinecap,
    strokeLinejoin: valueOf(element, 'stroke-linejoin') ?? outer.strokeLinejoin,
    strokeMiterlimit: number('stroke-miterlimit', outer.strokeMiterlimit),
  }
}

/** One element's shape as its subpaths, each a list of path commands; nothing for an element that isn't a shape. */
function shapeOf(element: Element): Command[][] | null {
  const n = (name: string) => Number.parseFloat(valueOf(element, name) ?? '0')
  const made = graphics() // the shape functions write its path, read back here
  switch (element.localName) {
    case 'path': {
      // a subpath per move
      const subpaths: Command[][] = []
      for (const command of pathCommands(valueOf(element, 'd') ?? ''))
        if (command.op === 'move' || subpaths.length === 0)
          subpaths.push([command])
        else subpaths.at(-1)!.push(command)
      return subpaths
    }
    case 'rect': {
      const [x, y, width, height] = [n('x'), n('y'), n('width'), n('height')]
      const [rx, ry] = [n('rx'), n('ry')]
      if (rx > 0 && ry > 0 && rx !== ry)
        report(
          `a <rect>'s corners are ${rx} wide and ${ry} high, which isn't read; they are drawn ${rx} round`,
        )
      const radius = rx || ry
      if (radius > 0) roundRect(made, x, y, width, height, radius)
      else rect(made, x, y, width, height)
      return [made.path]
    }
    case 'circle':
      ellipse(made, n('cx'), n('cy'), n('r'), n('r')) // an ellipse stays one under an uneven viewBox
      return [made.path]
    case 'ellipse':
      ellipse(made, n('cx'), n('cy'), n('rx'), n('ry'))
      return [made.path]
    case 'line':
      poly(made, [n('x1'), n('y1'), n('x2'), n('y2')], false)
      return [made.path]
    case 'polygon':
    case 'polyline': {
      const points = (valueOf(element, 'points') ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number)
      poly(made, points, element.localName === 'polygon')
      return [made.path]
    }
  }
  return null
}

/**
 * A path's subpaths as what `rule` fills, as a browser fills it: each a
 * shape to fill (by `by`) with the holes to cut out of it. One subpath is
 * filled by the rule itself, curves and all. Subpaths that don't cross
 * each other are nested: the region inside one and outside those just
 * inside it goes round as many times as the subpaths around it turn, and
 * is filled or not by that. Subpaths that cross each other are cut where
 * they cross (crossing.ts), their curves as straight runs a tenth of a
 * pixel close.
 */
function fillParts(
  subpaths: Command[][],
  rule: FillRule,
): { outline: Command[]; holes: Command[][]; by: FillRule }[] {
  if (subpaths.length === 1)
    return [{ outline: subpaths[0]!, holes: [], by: rule }]
  const flat = subpaths.map((run) => flatten(run, 0.1)[0]?.points ?? [])
  const rings = flat.map((points) => {
    const ring: [number, number][] = []
    for (let i = 0; i + 1 < points.length; i += 2)
      ring.push([points[i]!, points[i + 1]!])
    return ring
  })
  if (edgesCross(rings))
    return filledShapes(rings, rule).shapes.map(({ outline, holes }) => ({
      outline: polyline(outline),
      holes: holes.map(polyline),
      by: 'nonzero',
    }))
  // which way each subpath turns: the sign of its area (shoelace)
  const turn = flat.map((p) => {
    let twice = 0
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
      twice += p[j]! * p[i + 1]! - p[i]! * p[j + 1]!
    return Math.sign(twice)
  })
  const inside = (i: number, j: number) =>
    i !== j &&
    flat[i]!.length >= 2 &&
    flat[j]!.length >= 6 &&
    contains(flat[j]!, flat[i]![0]!, flat[i]![1]!)
  const depth = subpaths.map(
    (_, i) => subpaths.filter((_, j) => inside(i, j)).length,
  )
  const turns = subpaths.map((_, i) =>
    subpaths.reduce(
      (sum, _, j) => (j === i || inside(i, j) ? sum + turn[j]! : sum),
      0,
    ),
  )
  const kept = (i: number) =>
    rule === 'nonzero' ? turns[i] !== 0 : Math.abs(turns[i]!) % 2 === 1
  return subpaths.flatMap((outline, i) =>
    kept(i)
      ? [
          {
            outline,
            holes: subpaths.filter(
              (_, j) => depth[j] === depth[i]! + 1 && inside(j, i),
            ),
            by: rule,
          },
        ]
      : [],
  )
}

/** A ring of points as a path: a move, lines, and back. */
function polyline(ring: readonly [number, number][]): Command[] {
  const [[x, y], ...rest] = ring as [[number, number], ...[number, number][]]
  return [
    { op: 'move', x, y },
    ...rest.map(([x, y]) => ({ op: 'line' as const, x, y })),
    { op: 'close' },
  ]
}

/** How far inside a curve's own box the box of its cut corners may be, in pixels: a hundredth. */
const BOX_TOLERANCE = 0.01

/** The box around every point of an element's subpaths, `[left, top, width, height]`, its curves within `tolerance`: its geometry, without a stroke. */
function boxOf(
  shape: Command[][],
  tolerance: number,
): [number, number, number, number] {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { points } of flatten(shape.flat(), tolerance))
    for (let i = 0; i < points.length; i += 2) {
      left = Math.min(left, points[i]!)
      right = Math.max(right, points[i]!)
      top = Math.min(top, points[i + 1]!)
      bottom = Math.max(bottom, points[i + 1]!)
    }
  return [left, top, right - left, bottom - top]
}

/** A number, or a percentage as a fraction. */
function amount(value: string | null, otherwise: number): number {
  if (value === null) return otherwise
  const n = Number.parseFloat(value)
  return value.trim().endsWith('%') ? n / 100 : n
}

/**
 * The gradient an `id` names, at `opacity`, on a shape drawn through
 * `matrix`. What it leaves out it takes from the gradient its `href`
 * names, and so on down, as SVG says: its stops, units, transform and
 * spread from any gradient, its line or circles only from one of its
 * own kind. Its points are placed as SVG places them, all in one matrix: through
 * its `gradientTransform`, then over `box` (objectBoundingBox, the
 * default: the whole element's box in its own units, `[left, top,
 * width, height]`, all its subpaths, without its stroke's width, as a
 * browser's) or not (userSpaceOnUse), then through the shape's `matrix`.
 * No stops paint nothing, and a line of no length or a radius of 0 the
 * last stop's colour, as SVG says. A focal circle equal to the circle
 * paints the last stop's colour too with pad, and the stops' average with
 * repeat and reflect, as the SVG Working Group voted (Chromium and WebKit
 * paint the first colour inside it with pad, Firefox the last colour with
 * every spread), and one reaching outside it a cone, as a canvas paints it. What can't be painted as SVG says (a negative radius, an
 * unknown spread, one over a box with no width or no height, one
 * squashed flat) is reported and the paint skipped.
 */
function gradientOf(
  file: Document,
  id: string,
  opacity: number,
  matrix: Matrix,
  box: readonly [number, number, number, number],
): FillStyle | null {
  const element = file.getElementById(id)
  const name = element?.localName
  if (!element || (name !== 'linearGradient' && name !== 'radialGradient')) {
    report(
      `url(#${id}) names no linearGradient or radialGradient; it is skipped`,
    )
    return null
  }
  // the gradient and those its href names, in order, each once: what one leaves out, the next one says
  const chain: Element[] = []
  for (let at: Element | null = element; at && !chain.includes(at);) {
    chain.push(at)
    const href: string | null =
      at.getAttribute('href') ?? at.getAttribute('xlink:href')
    const named: Element | null = href?.startsWith('#')
      ? file.getElementById(href.slice(1))
      : null
    const gradient: boolean =
      named?.localName === 'linearGradient' ||
      named?.localName === 'radialGradient'
    at = gradient ? named : null
  }
  const anyKind = (attribute: string) =>
    chain.find((e) => e.hasAttribute(attribute))?.getAttribute(attribute) ??
    null
  const ownKind = (attribute: string) =>
    chain
      .find((e) => e.localName === name && e.hasAttribute(attribute))
      ?.getAttribute(attribute) ?? null
  const spread = anyKind('spreadMethod') ?? 'pad'
  const wrapMode = (
    { pad: 'clamp', repeat: 'repeat', reflect: 'mirror' } as const
  )[spread as 'pad']
  if (!wrapMode) {
    report(
      `the gradient #${id}'s spreadMethod "${spread}" isn't read; it is skipped`,
    )
    return null
  }
  // the stops are those of the first gradient down the chain that has any
  const holder = chain.find((e) => e.querySelector('stop'))
  const colorStops: ColorStop[] = [
    ...(holder?.querySelectorAll('stop') ?? []),
  ].map((stop) => {
    const [r, g, b, a] = straight(
      valueOf(stop, 'stop-color') ?? 'black',
      'island',
    )
    const alpha = a * amount(valueOf(stop, 'stop-opacity'), 1) * opacity
    const offset = Math.min(
      1,
      Math.max(0, amount(stop.getAttribute('offset'), 0)),
    )
    const color: ColorSource = [r, g, b, alpha]
    return { offset, color }
  })
  if (colorStops.length === 0) return null // no stops paint nothing, as SVG says: as 'none'
  const at = (attribute: string, otherwise: number) =>
    amount(ownKind(attribute), otherwise)
  // where its points go: through its own transform, over the box (objectBoundingBox) or in the file's units (userSpaceOnUse), then as the shape goes
  let placing = matrix
  if (anyKind('gradientUnits') !== 'userSpaceOnUse') {
    const [left, top, width, height] = box
    if (width === 0 || height === 0) {
      report(
        `the gradient #${id} spans its shape's box, which has no width or no height: a browser paints nothing with it; it is skipped`,
      )
      return null
    }
    placing = times(placing, [width, 0, 0, height, left, top])
  }
  const written = anyKind('gradientTransform')
  if (written !== null) {
    const own = transformOf(written)
    if (own === null)
      report(
        `the gradient #${id}'s gradientTransform "${written}" isn't a transform list; it is drawn without it, as a browser does`,
      )
    else placing = times(placing, own)
  }
  const [a, b, c, d] = placing
  if (!(placing.every(Number.isFinite) && a * d - b * c !== 0)) {
    report(
      `the gradient #${id} is squashed flat by its gradientTransform or its shape's transform, so it has no area to paint; it is skipped`,
    )
    return null
  }
  const placed = {
    colorStops,
    textureSpace: 'global',
    matrix: placing,
  } as const
  if (name === 'linearGradient') {
    const [x1, y1, x2, y2] = [
      at('x1', 0),
      at('y1', 0),
      at('x2', 1),
      at('y2', 0),
    ]
    // a line of no length paints the last stop's colour, as SVG says
    if (x1 === x2 && y1 === y2) return colorStops[colorStops.length - 1]!.color
    return linearGradient({
      start: [x1, y1],
      end: [x2, y2],
      wrapMode,
      ...placed,
    })
  }
  const [cx, cy, r] = [at('cx', 0.5), at('cy', 0.5), at('r', 0.5)]
  // a circle of no size paints the last stop's colour, as SVG says
  if (r === 0) return colorStops[colorStops.length - 1]!.color
  const [fx, fy, fr] = [at('fx', cx), at('fy', cy), at('fr', 0)]
  if (r < 0 || fr < 0) {
    report(
      `the radial gradient #${id}'s r is ${r} and its fr ${fr}; a negative radius is an error in SVG; it is skipped`,
    )
    return null
  }
  // the focal circle over the circle: no gradient between them, and every browser paints the area (radialGradient throws on it).
  // The SVG Working Group voted on 2019-03-18 (w3c/svgwg issue 648) for the last stop's colour with pad, and with repeat
  // and reflect for the stops repeated without end: their average, as Chromium and WebKit paint it (Firefox: the last colour)
  if (fx === cx && fy === cy && fr === r) {
    if (spread === 'pad') return colorStops[colorStops.length - 1]!.color
    // the average over 0 to 1 as Skia takes it (SkGradientBaseShader.cpp, average_gradient_color): each run between two
    // stops weighs the mean of its ends by its length, the first colour holds from 0 and the last up to 1; straight colours,
    // alpha not multiplied in. An offset below the one before it is that one, as SVG says
    const average: [number, number, number, number] = [0, 0, 0, 0]
    let from = 0
    let before = colorStops[0]!.color as readonly number[] // each stop's colour is [r, g, b, a], made above
    for (const stop of colorStops) {
      const to = Math.max(from, stop.offset)
      const color = stop.color as readonly number[]
      for (let i = 0; i < 4; i++)
        average[i] += ((to - from) * (before[i]! + color[i]!)) / 2
      from = to
      before = color
    }
    for (let i = 0; i < 4; i++) average[i] += (1 - from) * before[i]!
    return average
  }
  return radialGradient({
    center: [fx, fy],
    innerRadius: fr,
    outerCenter: [cx, cy],
    outerRadius: r,
    wrapMode,
    ...placed,
  })
}
