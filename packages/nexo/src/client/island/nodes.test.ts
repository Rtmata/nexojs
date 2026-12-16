/** The fields every island node has, as plain data. */
import { expect, test } from 'bun:test'
import { graphics } from './graphics'
import { group, sprite, type Group } from './nodes'
import type { Particles } from './particles'
import { text } from './text'

test("every node has a label, as Pixi's: null by default, the text you give it kept as it is, for logs and lookups of your own", () => {
  expect([group().label, graphics().label, text('x').label]).toEqual([
    null,
    null,
    null,
  ])
  expect(sprite({ width: 1, height: 1 }, { label: 'hero' }).label).toBe('hero')
})

test('the version counters are read, not set: only updateCacheTexture, updateRenderGroup and the particle functions move them', () => {
  const setByHand = (node: Group, sparks: Particles) => {
    // @ts-expect-error moved by updateCacheTexture: set back by hand, a cache would take a number it already drew as new
    node.cacheVersion = 0
    // @ts-expect-error moved by updateRenderGroup
    node.renderGroupVersion++
    // @ts-expect-error moved by addParticle, removeParticle and updateParticles
    sparks.staticVersion = -1
  }
  expect(setByHand).toBeFunction()
})
