import { expect, test } from 'bun:test'
import type { Parent } from './nodes'
import { add, remove } from './tree'

const parent = (): Parent<object> => ({ children: [] })

test('add until the signal aborts; remove at once; a node lives in one parent', () => {
  const [stage, other] = [parent(), parent()]
  const ship = {}
  const life = new AbortController()
  add(stage, ship, { signal: life.signal })
  expect(stage.children).toEqual([ship])
  expect(() => add(other, ship, { signal: life.signal })).toThrow(
    'line: this node is already in a group',
  )
  life.abort()
  expect(stage.children).toEqual([])
  add(other, ship, { signal: new AbortController().signal })
  remove(other, ship)
  expect(other.children).toEqual([])
})

test('an aborted signal adds nothing; removing what is not there does nothing', () => {
  const stage = parent()
  const gone = AbortSignal.abort()
  add(stage, {}, { signal: gone })
  expect(stage.children).toEqual([])
  expect(() => remove(stage, {})).not.toThrow()
})

test('a signal that ended an earlier stay never takes the node out of a later one', () => {
  const [hand, card] = [parent(), {}]
  const [turn1, turn2] = [new AbortController(), new AbortController()]
  add(hand, card, { signal: turn1.signal })
  remove(hand, card)
  add(hand, card, { signal: turn2.signal })
  turn1.abort()
  expect(hand.children).toEqual([card])
})

test('a node never goes inside itself or inside one of its own children', () => {
  const signal = new AbortController().signal
  const group = parent()
  expect(() => add(group, group, { signal })).toThrow(
    "line: a node can't go inside itself or inside one of its own children",
  )
  const [outer, inner] = [parent(), parent()]
  add(outer, inner, { signal })
  expect(() => add(inner, outer, { signal })).toThrow(
    "line: a node can't go inside itself or inside one of its own children",
  )
  expect(inner.children).toEqual([])
})
