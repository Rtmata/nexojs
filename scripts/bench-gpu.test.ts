import { expect, test } from 'bun:test'
import { tooBusy } from './bench-gpu'

test('a bench refuses a busy machine, saying how busy, and runs on a quiet one', () => {
  expect(tooBusy({ load: 4, cores: 12 })).toBe(
    'bench: the machine is busy (load average 4.00 over the last minute, more than a quarter of its 12 cores): what else runs would show in the frame times; close it and try again',
  )
  expect(tooBusy({ load: 3, cores: 12 })).toBeNull()
  expect(tooBusy({ load: 0.5, cores: 4 })).toBeNull()
})
