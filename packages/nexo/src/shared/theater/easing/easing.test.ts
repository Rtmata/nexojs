import { describe, expect, test } from 'bun:test'
import { backIn, backInOut, backOut, backWith } from './back'
import { bounceIn, bounceOut } from './bounce'
import { fromCss } from './css'
import { cubicBezier } from './cubic-bezier'
import { inOut, linear, out } from './easing'
import { elasticIn, elasticInOut, elasticOut, elasticWith } from './elastic'
import { expoIn, expoOut } from './expo'
import { linearPoints } from './linear-points'
import { quadIn, quadInOut, quadOut } from './quad'
import { steps } from './steps'
import { toCss } from './to-css'

describe('Penner families', () => {
  test('every curve starts at 0 and ends at 1', () => {
    for (const easing of [
      quadIn,
      quadOut,
      quadInOut,
      backIn,
      backOut,
      backInOut,
      bounceOut,
      elasticOut,
    ]) {
      expect(easing(0)).toBeCloseTo(0, 10)
      expect(easing(1)).toBeCloseTo(1, 10)
    }
  })

  test('out and inOut are mirrors of the in curve', () => {
    expect(out(quadIn)(0.25)).toBeCloseTo(1 - quadIn(0.75), 12)
    expect(inOut(quadIn)(0.25)).toBeCloseTo(quadIn(0.5) / 2, 12)
  })

  test('back pulls before 0 and overshoots past 1', () => {
    expect(backIn(0.2)).toBeLessThan(0)
    expect(backOut(0.8)).toBeGreaterThan(1)
  })

  test("back with an overshoot of one's own: Penner's by default, the same curves; a bigger one pulls further; ends stay put", () => {
    const penner = backWith()
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      expect(penner.backIn(t)).toBe(backIn(t))
      expect(penner.backOut(t)).toBe(backOut(t))
      expect(penner.backInOut(t)).toBe(backInOut(t))
    }
    const gsap = backWith(1.7) // gsap's back.out(1.7)
    expect(gsap.backOut(0.5)).toBeCloseTo(1 - 0.25 * (2.7 * 0.5 - 1.7), 12)
    const strong = backWith(4)
    expect(strong.backIn(0.2)).toBeLessThan(backIn(0.2))
    for (const easing of Object.values(strong)) {
      expect(easing(0)).toBeCloseTo(0, 10)
      expect(easing(1)).toBeCloseTo(1, 10)
    }
    expect(() => backWith(Number.NaN)).toThrow(
      'theater: back: overshoot is NaN; give a number, 1.70158 by default',
    )
  })
})

/** Where gsap's easings are read below, and what it gives there (computed with gsap 3 once). */
const SAMPLES = [0.05, 0.1, 0.2, 0.3, 0.45, 0.5, 0.6, 0.75, 0.9, 0.97]

describe("elastic, bounce and expo: gsap's", () => {
  test("elastic with an amplitude and period of one's own: Penner's by default, the same curves; gsap's values at its own", () => {
    const penner = (t: number) =>
      Math.sin((13 * Math.PI * t) / 2) * 2 ** (10 * (t - 1))
    const defaults = elasticWith()
    for (const t of SAMPLES) {
      expect(defaults.elasticIn(t)).toBeCloseTo(penner(t), 12)
      expect(defaults.elasticOut(t)).toBeCloseTo(1 - penner(1 - t), 12)
      expect(elasticIn(t)).toBeCloseTo(penner(t), 12)
      expect(elasticOut(t)).toBeCloseTo(1 - penner(1 - t), 12)
      const inOut = t < 0.5 ? penner(2 * t) / 2 : 1 - penner(2 - 2 * t) / 2
      expect(elasticInOut(t)).toBeCloseTo(inOut, 12)
    }
    // gsap's elastic.out(1, 0.3), elastic.inOut(1, 0.45) and elastic.out(0.5, 0.3)
    const GSAP_OUT = [
      0.6464466094067263, 1.25, 1.125, 0.875, 1.0441941738241591, 1.015625,
      0.984375, 1.00552427172802, 0.998046875, 0.9998743265296998,
    ]
    const GSAP_IN_OUT = [
      0.0009765625, 0.00033915659700572975, -0.00390625, 0.023938888847468087,
      0.04341204441673269, 0.5, 1.1174615775982386, 0.988030555576266,
      0.9996608434029943, 0.9993723630134073,
    ]
    const GSAP_LOW = [
      0.38762756430420553, 0.75, 1.125, 1.125, 1, 0.984375, 0.984375, 1,
      1.001953125, 1.0008934751955008,
    ]
    SAMPLES.forEach((t, i) => {
      expect(elasticWith(1, 0.3).elasticOut(t)).toBeCloseTo(GSAP_OUT[i]!, 12)
      expect(elasticWith(1, 0.45).elasticInOut(t)).toBeCloseTo(
        GSAP_IN_OUT[i]!,
        12,
      )
      expect(elasticWith(0.5, 0.3).elasticOut(t)).toBeCloseTo(GSAP_LOW[i]!, 12)
    })
    for (const easing of Object.values(elasticWith(2, 0.5))) {
      expect(easing(0)).toBeCloseTo(0, 10)
      expect(easing(1)).toBeCloseTo(1, 10)
    }
  })

  test('elastic refuses an amplitude or a period that is not a number above 0', () => {
    for (const amplitude of [0, -1, NaN, Infinity]) {
      expect(() => elasticWith(amplitude)).toThrow(RangeError)
    }
    for (const period of [0, -0.3, NaN, Infinity]) {
      expect(() => elasticWith(1, period)).toThrow(RangeError)
    }
    expect(() => elasticWith(0)).toThrow(
      'theater: elastic: amplitude is 0; give a number above 0, 1 by default',
    )
    expect(() => elasticWith(1, NaN)).toThrow(
      'theater: elastic: period is NaN; give a number above 0, 4/13 by default',
    )
  })

  test("bounceOut is Penner's, as gsap's bounce.out: four bounces from 1/2.75", () => {
    const GSAP = [
      0.018906250000000003, 0.07562500000000001, 0.30250000000000005,
      0.6806249999999999, 0.81890625, 0.765625, 0.7725, 0.97265625,
      0.9881249999999999, 0.98618125,
    ]
    SAMPLES.forEach((t, i) => {
      expect(bounceOut(t)).toBeCloseTo(GSAP[i]!, 12)
      expect(bounceIn(t)).toBeCloseTo(1 - bounceOut(1 - t), 12)
    })
    expect(bounceOut(0)).toBe(0)
    expect(bounceOut(1)).toBe(1)
  })

  test("expoIn is gsap's blend: from 0 with no jump, landing on 1", () => {
    const GSAP_IN = [
      0.0000690682403502488, 0.0001962125, 0.0008324500000000001, 0.00285405,
      0.014510760204185827, 0.0234375, 0.0561624, 0.17707715037872768,
      0.5031441000000001, 0.8128739846134183,
    ]
    const GSAP_OUT = [
      0.29149396334153, 0.4968558999999999, 0.7475711999999999,
      0.8772053000000001, 0.9632369161154624, 0.9765625, 0.9912924,
      0.998435826599245, 0.9998037875, 0.9999639306088853,
    ]
    SAMPLES.forEach((t, i) => {
      expect(expoIn(t)).toBeCloseTo(GSAP_IN[i]!, 12)
      expect(expoOut(t)).toBeCloseTo(GSAP_OUT[i]!, 12)
    })
    expect(expoIn(0)).toBe(0)
    expect(expoIn(1)).toBe(1)
    expect(expoOut(1)).toBe(1)
  })
})

describe('cubic-bezier', () => {
  test('for any point on the curve, the easing at its x is its y', () => {
    const [x1, y1, x2, y2] = [0.2, 0.8, 0.2, 1]
    const ease = cubicBezier(x1, y1, x2, y2)
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const x = 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3
      const y = 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3
      expect(ease(x)).toBeCloseTo(y, 5)
    }
  })

  test('a flat start (slope 0 at x = 0) still solves', () => {
    expect(cubicBezier(0.42, 0, 1, 1)(0)).toBe(0)
    expect(cubicBezier(0.42, 0, 1, 1)(1)).toBeCloseTo(1, 6)
  })

  test('x outside [0, 1] is refused, as CSS does', () => {
    expect(() => cubicBezier(-0.1, 0, 1, 1)).toThrow(
      'theater: cubic-bezier x values',
    )
  })
})

describe('steps', () => {
  test('jump-end holds the start, jump-start jumps right away', () => {
    expect(steps(4, 'jump-end')(0.3)).toBe(0.25)
    expect(steps(4, 'jump-start')(0.3)).toBe(0.5)
    expect(steps(4, 'jump-end')(1)).toBe(1)
  })

  test('jump-none lands on both ends, jump-both on neither inside', () => {
    expect(steps(5, 'jump-none')(0)).toBe(0)
    expect(steps(5, 'jump-none')(1)).toBe(1)
    expect(steps(3, 'jump-both')(0)).toBe(0.25)
  })

  test('jump-none needs two steps', () => {
    expect(() => steps(1, 'jump-none')).toThrow('at least 2')
  })

  test('an unknown position says which ones there are', () => {
    expect(() => steps(4, 'sideways' as never)).toThrow('jump-start')
    expect(() => steps(4, 'constructor' as never)).toThrow(RangeError)
  })
})

describe('linear()', () => {
  test('stops without an input are spread evenly', () => {
    const easing = linearPoints([{ value: 0 }, { value: 0.25 }, { value: 1 }])
    expect(easing(0.25)).toBeCloseTo(0.125, 12)
    expect(easing(0.75)).toBeCloseTo(0.625, 12)
  })

  test('two stops at one input are a jump; the later value wins', () => {
    const easing = linearPoints([
      { value: 0 },
      { value: 0, at: 0.5 },
      { value: 1, at: 0.5 },
      { value: 1 },
    ])
    expect(easing(0.5)).toBe(1)
    expect(easing(0.49)).toBe(0)
  })

  test('an input lower than one before it is raised to it', () => {
    const easing = linearPoints([
      { value: 0 },
      { value: 0.5, at: 0.6 },
      { value: 0.8, at: 0.2 },
      { value: 1 },
    ])
    expect(easing(0.6)).toBe(0.8)
  })

  test('outside 0–1 the end lines keep their slope', () => {
    expect(linearPoints([{ value: 0 }, { value: 1 }])(1.5)).toBe(1.5)
  })
})

describe('fromCss', () => {
  test('keywords are their cubic-bezier()', () => {
    expect(fromCss('ease-out')(0.5)).toBeCloseTo(
      cubicBezier(0, 0, 0.58, 1)(0.5),
      12,
    )
    expect(fromCss(' Linear ')(0.3)).toBe(0.3)
  })

  test('functions are read from their arguments', () => {
    expect(fromCss('steps(4, jump-start)')(0.3)).toBe(0.5)
    expect(fromCss('linear(0, 0.25 75%, 1)')(0.75)).toBeCloseTo(0.25, 12)
    expect(fromCss('linear(0, 1 20% 80%, 0)')(0.5)).toBe(1)
  })

  test('anything else says what a CSS easing is', () => {
    expect(() => fromCss('outBack')).toThrow(
      'theater: "outBack" is not a CSS easing',
    )
    expect(() => fromCss('cubic-bezier(1, 2)')).toThrow('four numbers')
    expect(() => fromCss('linear(0, 1 0.5)')).toThrow('a percentage')
  })

  test('an empty or misspelled argument is a SyntaxError, not a number', () => {
    for (const css of [
      'cubic-bezier(,,,)',
      'cubic-bezier(0.2, x, 0.2, 1)',
      'linear(a, b)',
      'linear()',
      'linear(0, 1 20% 40% 60%)',
      'linear(0, 1 x%)',
      'steps(4, sideways)',
      'steps(, end)',
      'steps(4, end, start)',
      'constructor',
      'constructor(1)',
    ]) {
      expect(() => fromCss(css)).toThrow(SyntaxError)
    }
  })
})

describe('toCss', () => {
  test('a stop every 10 ms, four decimals', () => {
    expect(toCss(linear, 40)).toBe('linear(0, 0.25, 0.5, 0.75, 1)')
  })

  test('a duration that is not 0 ms or more says so', () => {
    for (const duration of [NaN, Infinity, -10]) {
      expect(() => toCss(linear, duration)).toThrow(
        'theater: toCss samples a duration of 0 ms or more',
      )
    }
  })

  test('the curve read back is the curve sampled', () => {
    const css = toCss(elasticOut, 600)
    const back = fromCss(css)
    expect(back(0.5)).toBeCloseTo(elasticOut(0.5), 3)
  })
})
