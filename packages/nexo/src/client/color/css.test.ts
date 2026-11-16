import { expect, test } from 'bun:test'
import { premultiplied, rgb, straight } from './css'

test('0xRRGGBB is opaque, each channel 0 to 1', () => {
  expect(straight(0xff0000, 'island')).toEqual([1, 0, 0, 1])
  expect(straight(0x0080ff, 'island')).toEqual([0, 128 / 255, 1, 1])
})

test('an array is straight red, green, blue and alpha; alpha 1 when left out', () => {
  expect(straight([1, 0.5, 0, 0.25], 'island')).toEqual([1, 0.5, 0, 0.25])
  expect(straight([0, 0, 1], 'island')).toEqual([0, 0, 1, 1])
})

test('premultiplied multiplies red, green and blue by alpha, any form', () => {
  expect(premultiplied([1, 0, 0, 0.5], 'island')).toEqual([0.5, 0, 0, 0.5])
  expect(premultiplied(0x00ff00, 'island')).toEqual([0, 1, 0, 1])
})

test('rgb takes an opaque colour; one with an alpha of its own throws, saying where it goes', () => {
  expect(rgb(0xff0000, 'glass')).toEqual([1, 0, 0])
  expect(rgb([0, 1, 0, 1], 'glass')).toEqual([0, 1, 0])
  expect(() => rgb([0, 1, 0, 0.5], 'glass', 'alpha')).toThrow(
    "glass: [0, 1, 0, 0.5] has an alpha of its own, which isn't read here; write it opaque, and its alpha in `alpha` (alpha: 0.5)",
  )
  expect(() => rgb([0, 1, 0, 0.5], 'glass')).toThrow(
    'a colour here is opaque: write it without alpha',
  )
})

test('what is not a colour throws, naming it and the module', () => {
  expect(() => straight(0x1000000, 'island')).toThrow(
    'island: 16777216 is not a colour',
  )
  expect(() => straight(1.5, 'glass')).toThrow(
    'glass: 1.5 is not a colour: 0xRRGGBB is a whole number; round it down with Math.floor(1.5)',
  )
  expect(() => straight([255, 0, 0], 'island')).toThrow(
    'island: [255, 0, 0] is not a colour',
  )
  // @ts-expect-error two numbers are no colour: the type says so, and so does the reader
  expect(() => straight([1, 0], 'island')).toThrow(
    'island: [1, 0] is not a colour',
  )
})
