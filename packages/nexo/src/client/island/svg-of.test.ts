import { expect, test } from 'bun:test'
import { linearGradient, pattern } from './fills'
import {
  circle,
  cut,
  ellipse,
  fill,
  graphics,
  image,
  lineTo,
  moveTo,
  rect,
  stroke,
} from './graphics'
import { svgOf } from './svg-of'
import { svgPath } from './svg-path'
import { DEFAULT_CURVE_TOLERANCE, meshesOf } from './vector/mesh'
import { flatten } from './vector/path'

const red = [1, 0, 0, 1] as const

test('a filled rectangle is one path, in a viewBox round what the node covers', () => {
  const g = graphics()
  rect(g, 10, 20, 30, 40)
  fill(g, red)
  expect(svgOf(g)).toBe(
    '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="40" viewBox="10 20 30 40"><path d="M10 20L40 20L40 60L10 60Z" fill="#ff0000"/></svg>',
  )
})

test('numbers are written with precision decimals, 2 by default', () => {
  const g = graphics()
  rect(g, 1 / 3, 0, 1, 1)
  fill(g, red)
  expect(svgOf(g)).toContain('M0.33 0L1.33 0')
  expect(svgOf(g, { precision: 4 })).toContain('M0.3333 0L1.3333 0')
  expect(() => svgOf(g, { precision: -1 })).toThrow(
    'island: svgOf takes a precision from 0 to 20 decimals, not -1',
  )
})

test('each shape of a path is a path of its own; a hole is cut out of the shape it lies in, even-odd', () => {
  const g = graphics()
  rect(g, 0, 0, 10, 10)
  rect(g, 20, 0, 10, 10)
  fill(g, red)
  rect(g, 2, 2, 4, 4)
  cut(g)
  const text = svgOf(g)
  expect(text).toContain(
    '<path d="M0 0L10 0L10 10L0 10ZM2 2L6 2L6 6L2 6Z" fill="#ff0000" fill-rule="evenodd"/>',
  )
  expect(text).toContain('<path d="M20 0L30 0L30 10L20 10Z" fill="#ff0000"/>')
})

test("a fill with the 'evenodd' rule says so", () => {
  const g = graphics()
  moveTo(g, 0, -10)
  lineTo(g, 6, 8)
  lineTo(g, -9, -3)
  lineTo(g, 9, -3)
  lineTo(g, -6, 8)
  fill(g, red, 'evenodd')
  expect(svgOf(g)).toContain('fill="#ff0000" fill-rule="evenodd"/>')
})

test('a star drawn in one stroke, filled nonzero with a hole cut in its middle, is written so a browser fills what island does', () => {
  const g = graphics()
  moveTo(g, 0, -10)
  lineTo(g, 6, 8)
  lineTo(g, -9, -3)
  lineTo(g, 9, -3)
  lineTo(g, -6, 8)
  fill(g, red)
  circle(g, 0, 1, 1.5)
  cut(g)
  // read back as a browser reads it: its d by its fill-rule
  const text = svgOf(g)
  const d = /<path d="([^"]+)"/.exec(text)![1]!
  const rule = text.includes('fill-rule="evenodd"') ? 'evenodd' : 'nonzero'
  const back = graphics()
  svgPath(back, d)
  fill(back, red, rule)
  const { positions } = meshesOf(back, 1, DEFAULT_CURVE_TOLERANCE)[0]!
  const inside = (x: number, y: number) => {
    let count = 0
    for (let i = 0; i < positions.length; i += 6) {
      const [ax, ay, bx, by, cx, cy] = positions.slice(i, i + 6) as number[]
      const s = [
        (bx! - ax!) * (y - ay!) - (by! - ay!) * (x - ax!),
        (cx! - bx!) * (y - by!) - (cy! - by!) * (x - bx!),
        (ax! - cx!) * (y - cy!) - (ay! - cy!) * (x - cx!),
      ]
      if (s.every((v) => v > 0) || s.every((v) => v < 0)) count++
    }
    return count
  }
  expect(inside(0.2, 1.1)).toBe(0) // the hole
  expect(inside(0.3, 3.3)).toBe(1) // the middle round it, gone round twice
  expect(inside(0.1, -7)).toBe(1) // the top tip
})

test('a see-through colour is its colour and an opacity', () => {
  const g = graphics()
  rect(g, 0, 0, 1, 1)
  fill(g, [0, 0, 1, 0.5])
  expect(svgOf(g)).toContain('fill="#0000ff" fill-opacity="0.5"')
})

test('a circle is written as arcs, a half turn at most each', () => {
  const g = graphics()
  circle(g, 0, 0, 5)
  fill(g, red)
  expect(svgOf(g)).toContain('d="M5 0L5 0A5 5 0 0 1 -5 0A5 5 0 0 1 5 0Z"')
})

test("a stroke keeps its width, joins, caps and miter limit (SVG's own is 4)", () => {
  const g = graphics()
  moveTo(g, 0, 0)
  lineTo(g, 10, 0)
  lineTo(g, 10, 10)
  stroke(g, { width: 2, fill: red })
  moveTo(g, 0, 20)
  lineTo(g, 10, 20)
  stroke(g, { width: -3, fill: red, join: 'round', cap: 'square' })
  const text = svgOf(g)
  expect(text).toContain(
    'fill="none" stroke="#ff0000" stroke-width="2" stroke-miterlimit="10"/>',
  )
  expect(text).toContain(
    'stroke-width="3" stroke-linejoin="round" stroke-linecap="square"/>',
  )
})

test('a gradient is placed in the file’s units, over the box of the shape it fills', () => {
  const g = graphics()
  rect(g, 10, 20, 100, 50)
  fill(
    g,
    linearGradient({
      start: [0, 0],
      end: [1, 0],
      colorStops: [
        { offset: 0, color: red },
        { offset: 1, color: [0, 0, 1, 0.25] },
      ],
      wrapMode: 'mirror',
    }),
  )
  const text = svgOf(g)
  expect(text).toContain(
    '<linearGradient id="nexo-paint-0" gradientUnits="userSpaceOnUse" gradientTransform="matrix(100 0 0 50 10 20)" spreadMethod="reflect" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff" stop-opacity="0.25"/></linearGradient>',
  )
  expect(text).toContain('fill="url(#nexo-paint-0)"')
})

test('a texture is a pattern with an image at the address href gives; without href it throws', () => {
  const panda = { width: 40, height: 20 }
  const g = graphics()
  image(g, panda, { x: 5, y: 5, tint: [1, 0.5, 0, 1] })
  expect(() => svgOf(g)).toThrow(
    "island: svgOf: a texture fill of a 40 × 20 texture has no address to write; pass href, which gives each texture's",
  )
  const text = svgOf(g, { href: () => 'panda.png?a&b' })
  expect(text).toContain(
    '<pattern id="nexo-paint-0" patternUnits="userSpaceOnUse" width="40" height="20" patternTransform="matrix(1 0 0 1 5 5)"><image href="panda.png?a&amp;b" width="40" height="20" preserveAspectRatio="none"/></pattern>',
  )
  // the tint multiplies the texture
  expect(text).toContain('values="1 0 0 0 0 0 0.5 0 0 0 0 0 0 0 0 0 0 0 1 0"')
  expect(text).toContain('filter="url(#nexo-paint-0-tint)"')
})

test('a global pattern of a half-size texture (resolution 0.5) is written as its full-size twin: the same tile', () => {
  const written = (tile: object) => {
    const g = graphics()
    rect(g, 0, 0, 8, 8)
    fill(g, pattern(tile as never, { repetition: 'repeat' }))
    return svgOf(g, { href: () => 't.png' })
  }
  const repeat = { wrapS: 'repeat', wrapT: 'repeat' }
  expect(written({ width: 2, height: 1, resolution: 0.5, ...repeat })).toBe(
    written({ width: 4, height: 2, ...repeat }),
  )
})

test("a pattern that doesn't repeat both ways can't be written", () => {
  const tile = { width: 2, height: 2, wrapS: 'repeat', wrapT: 'clamp' }
  const g = graphics()
  rect(g, 0, 0, 4, 4)
  fill(g, pattern(tile, { repetition: 'repeat-x' }))
  expect(() => svgOf(g, { href: () => 't.png' })).toThrow(
    "island: svgOf: a pattern repeating repeat-x can't be written: an SVG pattern repeats both ways",
  )
})

test('after an ellipse the pen is where it starts, (x + rx, y): a line drawn next starts there, in the file as island draws it', () => {
  const g = graphics()
  ellipse(g, 50, 50, 20, 10)
  lineTo(g, 100, 100)
  stroke(g, { width: 2, fill: red })
  expect(svgOf(g)).toContain('<path d="M70 50L100 100"')
  const [, line] = flatten(g.drawn[0]!.path, DEFAULT_CURVE_TOLERANCE)
  expect(line!.points).toEqual([70, 50, 100, 100])
})
