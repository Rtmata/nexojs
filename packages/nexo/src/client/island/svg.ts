import { straight } from '../color/css'
import type { ColorSource } from '../line/nodes'
import {
  linearGradient,
  radialGradient,
  type ColorStop,
  type FillStyle,
} from './fills'
import {
  circle,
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
import { pathCommands } from './svg-path'
import { contains } from './vector/mesh'
import { flatten, type Command } from './vector/path'

/** What an element and the groups around it say about how it is painted. */
interface Look {
  readonly fill: string
  readonly stroke: string
  readonly strokeWidth: number
  readonly fillOpacity: number
  readonly strokeOpacity: number
  readonly opacity: number
}

/** SVG's own: a black fill, no stroke, 1 wide. */
const SVG_LOOK: Look = {
  fill: 'black',
  stroke: 'none',
  strokeWidth: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
  opacity: 1,
}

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
 * and `g`, with their fill, stroke, stroke width and opacities, and the
 * linear and radial gradients they name. A path's subpaths that lie
 * inside another are its holes. Drawn in the file's own units. It reads
 * the file with the page's `DOMParser`, so it needs a page: in a worker
 * it throws, and `svgPath` reads a path's `d` there. What it can't draw
 * (text, an image, a `transform`) is reported and skipped.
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
      gradients.set(key, gradientOf(file, named[1]!, opacity))
    return gradients.get(key)!
  }
  const visit = (element: Element, outer: Look) => {
    const name = element.localName
    if (QUIET.has(name) || valueOf(element, 'display') === 'none') return
    if (element.hasAttribute('transform'))
      return report(`<${name}> has a transform, which isn't read`)
    const look = lookOf(element, outer)
    if (name === 'svg' || name === 'g') {
      for (const child of element.children) visit(child, look)
      return
    }
    const shape = shapeOf(element)
    if (!shape) return report(`<${name}> isn't read`)
    const filled =
      name === 'line'
        ? null
        : paintOf(look.fill, look.fillOpacity * look.opacity)
    if (filled !== null)
      for (const { outline, holes } of nested(shape)) {
        // each outer subpath filled, those inside it cut out of it
        write(g, ...outline)
        fill(g, filled)
        for (const hole of holes) {
          write(g, ...hole)
          cut(g)
        }
      }
    const stroked = paintOf(look.stroke, look.strokeOpacity * look.opacity)
    if (stroked !== null) {
      write(g, ...shape.flat())
      stroke(g, { width: look.strokeWidth, color: stroked })
    }
  }
  visit(root, SVG_LOOK)
}

/** Markup is reported, not thrown: the rest of the file still draws. */
function report(what: string): void {
  reportError(new Error(`island: svg: ${what}; it is skipped`))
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
      const radius = n('rx') || n('ry')
      if (radius > 0) roundRect(made, x, y, width, height, radius)
      else rect(made, x, y, width, height)
      return [made.path]
    }
    case 'circle':
      circle(made, n('cx'), n('cy'), n('r'))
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
): { outline: Command[]; holes: Command[][] }[] {
  const points = subpaths.map((run) => flatten(run, 0.5)[0]?.points ?? [])
  const inside = (i: number, j: number) =>
    i !== j &&
    points[i]!.length >= 2 &&
    points[j]!.length >= 6 &&
    contains(points[j]!, points[i]![0]!, points[i]![1]!)
  const depth = subpaths.map(
    (_, i) => subpaths.filter((_, j) => inside(i, j)).length,
  )
  return subpaths.flatMap((outline, i) =>
    depth[i]! % 2 === 1
      ? []
      : [
          {
            outline,
            holes: subpaths.filter(
              (_, j) => depth[j] === depth[i]! + 1 && inside(j, i),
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
): FillStyle | null {
  const element = file.getElementById(id)
  const name = element?.localName
  if (!element || (name !== 'linearGradient' && name !== 'radialGradient')) {
    report(`url(#${id}) names no linearGradient or radialGradient`)
    return null
  }
  if (element.hasAttribute('gradientTransform')) {
    report(`the gradient #${id} has a gradientTransform, which isn't read`)
    return null
  }
  const spread = element.getAttribute('spreadMethod') ?? 'pad'
  const wrapMode = (
    { pad: 'clamp', repeat: 'repeat', reflect: 'mirror' } as const
  )[spread as 'pad']
  if (!wrapMode || (name === 'radialGradient' && wrapMode !== 'clamp')) {
    report(`the gradient #${id}'s spreadMethod "${spread}" isn't read`)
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
  const textureSpace =
    element.getAttribute('gradientUnits') === 'userSpaceOnUse'
      ? 'global'
      : 'local'
  const at = (name: string, otherwise: number) =>
    amount(element.getAttribute(name), otherwise)
  if (name === 'linearGradient')
    return linearGradient({
      start: [at('x1', 0), at('y1', 0)],
      end: [at('x2', 1), at('y2', 0)],
      colorStops,
      textureSpace,
      wrapMode,
    })
  const [cx, cy] = [at('cx', 0.5), at('cy', 0.5)]
  return radialGradient({
    center: [at('fx', cx), at('fy', cy)],
    innerRadius: at('fr', 0),
    outerCenter: [cx, cy],
    outerRadius: at('r', 0.5),
    colorStops,
    textureSpace,
  })
}
