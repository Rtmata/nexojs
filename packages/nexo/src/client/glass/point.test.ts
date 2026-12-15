import { expect, test } from 'bun:test'
import type { Filter } from '../line/nodes'
import { advancedBloom } from './advanced-bloom'
import { bloom } from './bloom'
import { bulgePinch } from './bulge-pinch'
import { displacement } from './displacement'
import { dropShadow } from './drop-shadow'
import { glitch } from './glitch'
import { godray } from './godray'
import { kawaseBlur } from './kawase-blur'
import { motionBlur } from './motion-blur'
import { pixelate } from './pixelate'
import { pairOf, pointOf } from './point'
import { radialBlur } from './radial-blur'
import { reflection } from './reflection'
import { rgbSplit } from './rgb-split'
import { shockwave } from './shockwave'
import { tiltShift } from './tilt-shift'
import { twist } from './twist'
import { zoomBlur } from './zoom-blur'

test('a point is [x, y], given back as a new pair; anything else throws, shown as it is', () => {
  const given = [1, 2] as const
  expect(pointOf(given, "zoomBlur's center")).toEqual([1, 2])
  expect(pointOf(given, "zoomBlur's center")).not.toBe(given)
  expect(() => pointOf({ x: 1, y: 2 }, "zoomBlur's center")).toThrow(
    `glass: zoomBlur's center is {"x":1,"y":2}; write [x, y]`,
  )
  for (const wrong of [[1], [1, 2, 3], [NaN, 0], [1, '2'], 5, undefined])
    expect(() => pointOf(wrong, 'here')).toThrow('; write [x, y]')
  expect(() => pointOf([NaN, 0], 'here')).toThrow('here is [NaN, 0]')
  expect(() => pointOf(5, 'here', '[a, b]')).toThrow('here is 5; write [a, b]')
})

test('a pair also takes one number for both', () => {
  expect(pairOf(4, "bloom's strength")).toEqual([4, 4])
  expect(pairOf([4, 1], "bloom's strength")).toEqual([4, 1])
  expect(() => pairOf('4', "bloom's strength")).toThrow(
    "glass: bloom's strength is '4'; write [x, y], or one number for both",
  )
  expect(() => pairOf(NaN, 'here')).toThrow('here is NaN')
})

const map = { kind: 'sprite', texture: {} } as never

/** Every point of every filter: how to make the filter, the field, what the message names. */
const POINTS: [() => Filter, string, string][] = [
  [() => advancedBloom(), 'pixelSize', "advancedBloom's pixelSize"],
  [() => bloom(), 'strength', "bloom's strength"],
  [() => bulgePinch(), 'center', "bulgePinch's center"],
  [() => displacement({ map }), 'scale', "displacement's scale"],
  [() => dropShadow(), 'offset', "dropShadow's offset"],
  [() => dropShadow(), 'pixelSize', "dropShadow's pixelSize"],
  [() => glitch(), 'red', "glitch's red"],
  [() => glitch(), 'green', "glitch's green"],
  [() => glitch(), 'blue', "glitch's blue"],
  [() => godray({ parallel: false }), 'center', "godray's center"],
  [() => kawaseBlur(), 'pixelSize', "kawaseBlur's pixelSize"],
  [() => motionBlur(), 'velocity', "motionBlur's velocity"],
  [() => pixelate(), 'size', "pixelate's size"],
  [() => radialBlur(), 'center', "radialBlur's center"],
  [() => reflection(), 'amplitude', "reflection's amplitude"],
  [() => reflection(), 'waveLength', "reflection's waveLength"],
  [() => reflection(), 'alpha', "reflection's alpha"],
  [() => rgbSplit(), 'red', "rgbSplit's red"],
  [() => rgbSplit(), 'green', "rgbSplit's green"],
  [() => rgbSplit(), 'blue', "rgbSplit's blue"],
  [() => shockwave(), 'center', "shockwave's center"],
  [() => tiltShift(), 'start', "tiltShift's start"],
  [() => tiltShift(), 'end', "tiltShift's end"],
  [() => twist(), 'offset', "twist's offset"],
  [() => zoomBlur(), 'center', "zoomBlur's center"],
]

test.each(POINTS)(
  'a point field changed to { x, y } throws on the next make, naming it: %#',
  (made, field, where) => {
    const glass = made()
    Object.assign(glass, { [field]: { x: 1, y: 2 } })
    expect(() => glass.make(glass)).toThrow(
      `glass: ${where} is {"x":1,"y":2}; write [`,
    )
  },
)

test('a point option given as { x, y } throws when the filter is made', () => {
  const center = { x: 1, y: 2 } as never
  expect(() => zoomBlur({ center })).toThrow(
    `glass: zoomBlur's center is {"x":1,"y":2}; write [x, y]`,
  )
  expect(() => reflection({ alpha: center })).toThrow(
    'write [at the boundary, at the bottom]',
  )
  expect(() => pixelate({ size: center })).toThrow('or one number for both')
})

test('fields whose option takes one number take one number too, on the next make', () => {
  const shine = bloom()
  shine.strength = 6
  expect(shine.make(shine).screened).toHaveLength(4 + 4)
  const blocky = pixelate()
  blocky.size = 4
  expect(blocky.make(blocky).passes[0]!.uniforms!.uSize).toEqual([4, 4])
  const ripple = displacement({ map })
  ripple.scale = 5
  expect(ripple.make(ripple).passes[0]!.uniforms!.uScale).toEqual([5, 5])
  const lens = bulgePinch()
  lens.center = 0.25
  expect(lens.make(lens).passes[0]!.uniforms!.uCenter).toEqual([0.25, 0.25])
  for (const soft of [kawaseBlur(), advancedBloom(), dropShadow()]) {
    soft.pixelSize = 2
    soft.kernels = [1]
    // three kinds in one list: each made as a filter, as a renderer makes it
    const plan = (soft as Filter).make(soft)
    const offsets = plan.passes.map((p) => p.uniforms?.uOffset)
    expect(offsets).toContainEqual([3, 3]) // (1 + 0.5) * 2
  }
})
