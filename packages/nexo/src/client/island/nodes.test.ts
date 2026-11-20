/** The fields every island node has, as plain data. */
import { expect, test } from 'bun:test'
import { graphics } from './graphics'
import { group, sprite } from './nodes'
import { text } from './text'

test("every node has a label, as Pixi's: null by default, the text you give it kept as it is, for logs and lookups of your own", () => {
  expect([group().label, graphics().label, text('x').label]).toEqual([
    null,
    null,
    null,
  ])
  expect(sprite({ width: 1, height: 1 }, { label: 'hero' }).label).toBe('hero')
})
