import { expect, test } from 'bun:test'
import { built } from './service-worker'

test('built, in a worker bundled without the build, is an empty list of version dev', () => {
  expect(built).toEqual({ version: 'dev', immutable: [], pages: [] })
})
