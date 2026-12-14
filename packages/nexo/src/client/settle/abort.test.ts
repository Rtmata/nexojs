import { expect, test } from 'bun:test'
import { onAbortUntil } from './abort'

test('a signal already aborted runs onAbort at once', () => {
  let ran = false
  onAbortUntil(AbortSignal.abort(), () => (ran = true), new Promise(() => {}))
  expect(ran).toBe(true)
})
