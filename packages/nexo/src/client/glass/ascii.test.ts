import { expect, test } from 'bun:test'
import { ascii } from './ascii'

test("pixi-filters' defaults (AsciiFilter.DEFAULT_OPTIONS): size 8, white, the picture's own colours", () => {
  expect(ascii()).toMatchObject({
    size: 8,
    color: 0xffffff,
    replaceColor: false,
  })
})

test('a colour given turns replaceColor on, unless it says otherwise, as in Pixi', () => {
  expect(ascii({ color: 0x00ff00 }).replaceColor).toBe(true)
  expect(ascii({ color: 0x00ff00, replaceColor: false }).replaceColor).toBe(
    false,
  )
  expect(ascii({ replaceColor: true }).color).toBe(0xffffff)
})

test('the fields are packed into the uniforms of the next make; no padding', () => {
  const terminal = ascii()
  Object.assign(terminal, { size: 12, color: 0xff0000, replaceColor: true })
  expect(terminal.make(terminal)).toMatchObject({
    passes: [{ uniforms: { uSize: 12, uColor: [1, 0, 0], uReplaceColor: 1 } }],
    padding: 0,
  })
})
