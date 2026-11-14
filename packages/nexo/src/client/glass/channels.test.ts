import { expect, test } from 'bun:test'
import { channels } from './channels'

test('0xRRGGBB as 0 to 1 channels', () => {
  expect(channels(0xff0000)).toEqual([1, 0, 0])
  expect(channels(0x0080ff)).toEqual([0, 128 / 255, 1])
})
