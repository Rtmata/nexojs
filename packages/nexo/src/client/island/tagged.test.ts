/** Tagged text turned into a text's runs, as Pixi's parseTaggedText reads it. */
import { expect, test } from 'bun:test'
import { tagged } from './tagged'

const tags = {
  bold: { fontWeight: 'bold' },
  big: { fontSize: 40 },
} as const

test('each tag gives the text inside it its style; the rest has none of its own', () => {
  expect(tagged('<bold>PixiJS</bold> ships tags', tags)).toEqual([
    { text: 'PixiJS', style: { fontWeight: 'bold' } },
    { text: ' ships tags' },
  ])
})

test('nested tags add up, the inner one over the outer', () => {
  expect(tagged('a<bold>b<big>c</big>d</bold>', tags)).toEqual([
    { text: 'a' },
    { text: 'b', style: { fontWeight: 'bold' } },
    { text: 'c', style: { fontWeight: 'bold', fontSize: 40 } },
    { text: 'd', style: { fontWeight: 'bold' } },
  ])
})

test("a tag tagStyles doesn't name, a closing tag that doesn't close the last one, and a '<' with no '>' stay as text, as Pixi's", () => {
  expect(tagged('<i>x</i>', tags)).toEqual([{ text: '<i>x</i>' }])
  expect(tagged('<bold>x</big>y', tags)).toEqual([
    { text: 'x</big>y', style: { fontWeight: 'bold' } },
  ])
  expect(tagged('1 < 2', tags)).toEqual([{ text: '1 < 2' }])
})

test('with no tag styles, or no tag, the whole text is one run', () => {
  expect(tagged('<bold>x</bold>', {})).toEqual([{ text: '<bold>x</bold>' }])
  expect(tagged('plain', tags)).toEqual([{ text: 'plain' }])
})

test('a name every object has (toString, constructor) is a tag only when tagStyles names it: else it stays as text', () => {
  expect(tagged('<toString>x</toString>', {})).toEqual([
    { text: '<toString>x</toString>' },
  ])
  expect(tagged('<constructor>hola</constructor>', tags)).toEqual([
    { text: '<constructor>hola</constructor>' },
  ])
})
