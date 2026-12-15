import { expect, test } from 'bun:test'
import { SHARED_DEFAULTS } from './contract.fixture'
import type { Common, Filter, Mask } from './nodes'

test('a channel goes only with a soft mask: a shape mask reads no picture', () => {
  const node: Common = { ...SHARED_DEFAULTS, filters: [], listeners: {} }
  const soft: Mask = { node, soft: true, channel: 'luminance' }
  // @ts-expect-error: without soft: true, a channel would be ignored
  const shape: Mask = { node, channel: 'luminance' }
  expect([soft.node, shape.node]).toEqual([node, node])
})

test("a filter's make takes that very filter: a field it doesn't have doesn't compile", () => {
  interface Fade extends Filter {
    amount: number
  }
  // Types only: never called.
  const typeCheck = (base: Omit<Fade, 'make'>): Fade => ({
    ...base,
    // @ts-expect-error: a fade has `amount`, not `amont`
    make: (fade) => ({ passes: [], padding: fade.amont }),
  })
  expect(typeCheck).toBeFunction()
})
