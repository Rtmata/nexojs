/** The library's types: what a wrong use should fail to compile. */
import { expect, test } from 'bun:test'
import type {} from '../../bridge/events' // bridge's events, as a page with bridge has them
import type { FocusSpec } from '../pieces/focusgroup'

test("decode's, switch's and tooltip's own checks aren't public (never run)", () => {
  // @ts-expect-error scrambled is decode's own
  type Scrambled = typeof import('../pieces/decode').scrambled
  // @ts-expect-error hasSwitch is switch's own
  type HasSwitch = typeof import('../pieces/switch').hasSwitch
  // @ts-expect-error hasInterest is tooltip's own
  type HasInterest = typeof import('../pieces/tooltip').hasInterest
  const check = (): [Scrambled, HasSwitch, HasInterest] | undefined => undefined
  expect(typeof check).toBe('function')
})

test('a focusgroup behavior is one of the six it knows (never run)', () => {
  const check = () => {
    const spec: FocusSpec = {
      behavior: 'tablist',
      axis: 'inline',
      wrap: true,
      memory: true,
    }
    // @ts-expect-error not a behavior: it would be written as the group's role
    const wrong: FocusSpec = { ...spec, behavior: 'tablsit' }
    return wrong
  }
  expect(typeof check).toBe('function')
})

test("panels' and bridge's events arrive typed in addEventListener (never run)", () => {
  const check = () => {
    document.addEventListener('toast:dismiss', (event) => event.detail.reason)
    document.addEventListener('bridge:swapped', (event) => event.detail.signal)
    // @ts-expect-error a dismissal says its text and reason, nothing else
    document.addEventListener('toast:dismiss', (event) => event.detail.index)
  }
  expect(typeof check).toBe('function')
})
