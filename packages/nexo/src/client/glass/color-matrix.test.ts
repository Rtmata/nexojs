import { expect, test } from 'bun:test'
import * as film from './color-matrix'

const IDENTITY = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]

test('the identity and alpha 1 by default; make passes them as uniforms', () => {
  const made = film.colorMatrix()
  expect([made.matrix, made.alpha]).toEqual([IDENTITY, 1])
  made.alpha = 0.5
  expect(made.make(made).passes[0]!.uniforms).toEqual({
    uColorMatrix: IDENTITY,
    uAlpha: 0.5,
  })
})

test("sepia is Pixi's matrix", () => {
  const made = film.colorMatrix()
  film.sepia(made)
  expect(made.matrix).toEqual([
    0.393, 0.7689999, 0.18899999, 0, 0, 0.349, 0.6859999, 0.16799999, 0, 0,
    0.272, 0.5339999, 0.13099999, 0, 0, 0, 0, 0, 1, 0,
  ])
})

test("grayscale is Pixi's: every colour channel the sum times scale", () => {
  const made = film.colorMatrix()
  film.grayscale(made, 0.5)
  expect(made.matrix).toEqual([
    0.5, 0.5, 0.5, 0, 0, 0.5, 0.5, 0.5, 0, 0, 0.5, 0.5, 0.5, 0, 0, 0, 0, 0, 1,
    0,
  ])
})

test('brightness with multiply multiplies the matrix already there', () => {
  const made = film.colorMatrix()
  film.brightness(made, 2)
  film.brightness(made, 0.25, true)
  expect(made.matrix).toEqual([
    0.5, 0, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, 1, 0,
  ])
})

test('multiply keeps the constants: contrast then brightness', () => {
  const made = film.colorMatrix()
  film.contrast(made, 1) // v 2, offset -0.5
  film.brightness(made, 2, true)
  expect(made.matrix.slice(0, 5)).toEqual([4, 0, 0, 0, -0.5])
})

test('reset goes back to the identity', () => {
  const made = film.colorMatrix()
  film.lsd(made)
  film.reset(made)
  expect(made.matrix).toEqual(IDENTITY)
})

test("negative, toBGR, blackAndWhite, saturate and night are Pixi's", () => {
  const made = film.colorMatrix()
  film.negative(made)
  expect(made.matrix).toEqual([
    -1, 0, 0, 1, 0, 0, -1, 0, 1, 0, 0, 0, -1, 1, 0, 0, 0, 0, 1, 0,
  ])
  film.toBGR(made)
  expect(made.matrix.slice(0, 15)).toEqual([
    0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0,
  ])
  film.blackAndWhite(made)
  expect(made.matrix.slice(5, 10)).toEqual([0.3, 0.6, 0.1, 0, 0])
  film.desaturate(made) // saturate(-1): x 1/3, y 1/3
  expect(made.matrix[0]).toBeCloseTo(1 / 3, 12)
  film.night(made)
  expect(made.matrix.slice(0, 3)).toEqual([-0.2, -0.1, 0])
})

test('hue 0 is the identity; π (180°) is the same as Pixi computes it', () => {
  const made = film.colorMatrix()
  film.hue(made, 0)
  made.matrix.forEach((v, i) => expect(v).toBeCloseTo(IDENTITY[i]!, 12))
  film.hue(made, Math.PI)
  expect(made.matrix[0]).toBeCloseTo(-1 / 3, 12) // cos + (1 - cos) / 3
  expect(made.matrix[1]).toBeCloseTo(2 / 3, 12)
})

test("tint and colorTone read 0xRRGGBB; colorTone takes Pixi's defaults for what is left out", () => {
  const made = film.colorMatrix()
  film.tint(made, 0xff8000)
  expect([made.matrix[0], made.matrix[6], made.matrix[12]]).toEqual([
    1,
    128 / 255,
    0,
  ])
  film.colorTone(made)
  expect(made.matrix.slice(5, 9)).toEqual([1, 229 / 255, 128 / 255, 0.2])
  expect(made.matrix.slice(10, 14)).toEqual([51 / 255, 128 / 255, 0, 0.15])
})

test('0 is a value, not left out: black in colorTone, no desaturation or tone, no night', () => {
  const made = film.colorMatrix()
  film.colorTone(made, 0, 0, 0xffffff, 0)
  expect(made.matrix.slice(5, 20)).toEqual([
    1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0,
  ])
  film.night(made, 0)
  expect(made.matrix.slice(0, 15).every((v) => v === 0)).toBe(true)
  film.contrast(made, 0)
  expect(made.matrix.map((v) => v + 0)).toEqual(IDENTITY) // -0.5 * 0 is -0
})

test('predator scales its first three rows only', () => {
  const made = film.colorMatrix()
  film.predator(made, 0)
  expect(made.matrix.map(Math.abs)).toEqual([
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0,
  ])
})

test('the matrix given is copied: two filters never share one', () => {
  const given = [...IDENTITY]
  const made = film.colorMatrix({ matrix: given })
  made.matrix[0] = 2
  expect(given[0]).toBe(1)
})
