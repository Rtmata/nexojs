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
} from './graphics'
import { apply, type Matrix } from './matrix'
import { pathCommands } from './svg-path'
import { contains } from './vector/mesh'
import { flatten, type Command } from './vector/path'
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
 * miter limit, opacities, and the linear and radial gradients they name. A path's subpaths that lie
 * inside another are its holes. Its `viewBox` is fitted into its
 * `width` and `height` as a browser fits it (`preserveAspectRatio`
 * included), with no clipping: shapes reaching past it are reported.
 * It reads the file with the page's `DOMParser`, so it needs a page: in
 * a worker it throws, and `svgPath` reads a path's `d` there. What it can't draw (text, an image, a
 * `transform`) is reported and skipped; what it draws otherwise than
 * the file says (a `rect`'s `ry`, a hole `nonzero` would fill, a
 * `stroke-linejoin` of `arcs` or `miter-clip`) is reported too.
 *
 *   svg(logo, await (await fetch('/logo.svg')).text())
 */
export function svg(g: Graphics, text: string): void {
  if (typeof DOMParser === 'undefined')
    throw new Error('island: svg needs a page: in a worker, use svgPath')
  const file = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = file.documentElement
  if (root.localName !== 'svg' || file.querySelector('parsererror'))
    throw new Error("island: svg: the text isn't an SVG file the page can read")
  const { view, viewport } = viewOf(root)
  let past = false // whether a shape reaches past the viewport, which a browser clips
  const [sx, , , sy] = view
  const placed = (commands: Command[]): Command[] =>
    commands.map((command) => {
      // the file's units into the drawing's: a uniform scale keeps circles and arcs round
      if (command.op === 'close') return command
      const [x, y] = apply(view, command.x, command.y)
      if (command.op === 'move' || command.op === 'line')
        return { ...command, x, y }
      if (command.op === 'ellipse')
        return { ...command, x, y, rx: command.rx * sx, ry: command.ry * sy }
      if (command.op === 'arc')
        return { ...command, x, y, radius: command.radius * sx } // only round corners, refused below when stretched
      if (command.op === 'quadratic') {
        const [cx, cy] = apply(view, command.cx, command.cy)
        return { ...command, cx, cy, x, y }
      }
      const [c1x, c1y] = apply(view, command.c1x, command.c1y)
      const [c2x, c2y] = apply(view, command.c2x, command.c2y)
      return { ...command, c1x, c1y, c2x, c2y, x, y }
    })
  const gradients = new Map<string, FillStyle | null>() // by id and opacity: each made once
  const paintOf = (paint: string, opacity: number): FillStyle | null => {
    if (paint === 'none') return null
    const named = /^url\(\s*#([^)]+?)\s*\)/.exec(paint)
    if (!named) {
      if (opacity === 1) return paint
      const [r, g, b, a] = straight(paint, 'island')
      return [r, g, b, a * opacity]
    }
    const key = `${named[1]} ${opacity}`
    if (!gradients.has(key))
      gradients.set(key, gradientOf(file, named[1]!, opacity, view))
    return gradients.get(key)!
  }
  const visit = (element: Element, outer: Look) => {
    const name = element.localName
    if (QUIET.has(name) || valueOf(element, 'display') === 'none') return
    if (element.hasAttribute('transform'))
      return report(
        `<${name}> has a transform, which isn't read; it is skipped`,
      )
    const nestedView = ['viewBox', 'x', 'y'].some((a) =>
      element.hasAttribute(a),
    )
    if (name === 'svg' && element !== root && nestedView)
      return report(
        "an <svg> inside another has a viewBox or a place, which isn't read; it is skipped",
      )
    const look = lookOf(element, outer)
    if (name === 'svg' || name === 'g') {
      for (const child of element.children) visit(child, look)
      return
    }
    const read = shapeOf(element)
    if (!read) return report(`<${name}> isn't read; it is skipped`)
    const stretched = sx !== sy
    if (stretched && read.flat().some((command) => command.op === 'arc'))
      return report(
        "a <rect>'s round corners under a viewBox that stretches it unevenly aren't read; it is skipped",
      )
    const shape = read.map(placed)
    const filled =
      name === 'line'
        ? null
        : paintOf(look.fill, look.fillOpacity * look.opacity)
    if (filled !== null) {
      const parts = nested(shape)
      if (look.fillRule !== 'evenodd' && parts.some((part) => part.sameWay))
        report(
          `a <${name}>'s fill-rule is nonzero and a hole winds the way its outline does, which nonzero fills; it is drawn as a hole (even-odd)`,
        )
      for (const { outline, holes } of parts) {
        // each outer subpath filled, those inside it cut out of it
        write(g, ...outline)
        fill(g, filled)
        for (const hole of holes) {
          write(g, ...hole)
          cut(g)
        }
      }
    }
    const stroked = paintOf(look.stroke, look.strokeOpacity * look.opacity)
    const width = look.strokeWidth * Math.sqrt(Math.abs(sx * sy)) // an uneven stretch: the width scaled by the area's root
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
  visit(root, SVG_LOOK)
  if (past)
    report(
      `some shapes reach past the ${viewport![0]} × ${viewport![1]} viewport, which a browser clips; they are drawn whole`,
    )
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
 * The subpaths as outlines and their holes: a subpath inside an odd
 * number of others is a hole of the one just around it (SVG's even-odd
 * rule; a font or an icon tool winds holes the other way, which nonzero
 * fills the same).
 */
function nested(
  subpaths: Command[][],
): { outline: Command[]; holes: Command[][]; sameWay: boolean }[] {
  const points = subpaths.map((run) => flatten(run, 0.5)[0]?.points ?? [])
  // which way each subpath turns: the sign of its area (shoelace)
  const turn = points.map((p) => {
    let twice = 0
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
      twice += p[j]! * p[i + 1]! - p[i]! * p[j + 1]!
    return Math.sign(twice)
  })
  const inside = (i: number, j: number) =>
    i !== j &&
    points[i]!.length >= 2 &&
    points[j]!.length >= 6 &&
    contains(points[j]!, points[i]![0]!, points[i]![1]!)
  const depth = subpaths.map(
    (_, i) => subpaths.filter((_, j) => inside(i, j)).length,
  )
  const holeOf = (j: number, i: number) =>
    depth[j] === depth[i]! + 1 && inside(j, i)
  return subpaths.flatMap((outline, i) =>
    depth[i]! % 2 === 1
      ? []
      : [
          {
            outline,
            holes: subpaths.filter((_, j) => holeOf(j, i)),
            sameWay: subpaths.some(
              (_, j) => holeOf(j, i) && turn[j] === turn[i],
            ),
          },
        ],
  )
}

/** A number, or a percentage as a fraction. */
function amount(value: string | null, otherwise: number): number {
  if (value === null) return otherwise
  const n = Number.parseFloat(value)
  return value.trim().endsWith('%') ? n / 100 : n
}

/**
 * The gradient an `id` names, at `opacity`: its own stops, or those of
 * the gradient its `href` names. What island can't paint as SVG would
 * (a `gradientTransform`, a radial one that repeats) is reported and the
 * paint skipped.
 */
function gradientOf(
  file: Document,
  id: string,
  opacity: number,
  view: Matrix,
): FillStyle | null {
  const element = file.getElementById(id)
  const name = element?.localName
  if (!element || (name !== 'linearGradient' && name !== 'radialGradient')) {
    report(
      `url(#${id}) names no linearGradient or radialGradient; it is skipped`,
    )
    return null
  }
  if (element.hasAttribute('gradientTransform')) {
    report(
      `the gradient #${id} has a gradientTransform, which isn't read; it is skipped`,
    )
    return null
  }
  const spread = element.getAttribute('spreadMethod') ?? 'pad'
  const wrapMode = (
    { pad: 'clamp', repeat: 'repeat', reflect: 'mirror' } as const
  )[spread as 'pad']
  if (!wrapMode || (name === 'radialGradient' && wrapMode !== 'clamp')) {
    report(
      `the gradient #${id}'s spreadMethod "${spread}" isn't read; it is skipped`,
    )
    return null
  }
  // the stops are its own, or those of the gradient it names
  let holder: Element | null = element
  while (holder && !holder.querySelector('stop')) {
    const href: string | null =
      holder.getAttribute('href') ?? holder.getAttribute('xlink:href')
    holder = href?.startsWith('#') ? file.getElementById(href.slice(1)) : null
  }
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
  // in the file's units (userSpaceOnUse), its points go through the viewBox as the shapes do
  const global = element.getAttribute('gradientUnits') === 'userSpaceOnUse'
  const textureSpace = global ? 'global' : 'local'
  const [scale] = view
  const at = (name: string, otherwise: number) =>
    amount(element.getAttribute(name), otherwise)
  const point = (x: number, y: number) =>
    (global ? apply(view, x, y) : [x, y]) as [number, number]
  const length = (r: number) => (global ? r * scale : r)
  if (name === 'linearGradient')
    return linearGradient({
      start: point(at('x1', 0), at('y1', 0)),
      end: point(at('x2', 1), at('y2', 0)),
      colorStops,
      textureSpace,
      wrapMode,
    })
  if (global && view[0] !== view[3]) {
    report(
      `the radial gradient #${id} in the file's units, under a viewBox that stretches it unevenly, isn't read; it is skipped`,
    )
    return null
  }
  const [cx, cy] = [at('cx', 0.5), at('cy', 0.5)]
  return radialGradient({
    center: point(at('fx', cx), at('fy', cy)),
    innerRadius: length(at('fr', 0)),
    outerCenter: point(cx, cy),
    outerRadius: length(at('r', 0.5)),
    colorStops,
    textureSpace,
  })
}
