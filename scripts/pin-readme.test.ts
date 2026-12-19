import { expect, test } from 'bun:test'
import { pinnedTo } from './pin-readme'

const REPO = 'https://github.com/Rtmata/nexojs'

test("the repository's links move to the version's tag; other links stay", () => {
  const text = [
    `[keep](${REPO}/blob/v0.1.0/packages/nexo/src/server/keep/README.md)`,
    `[src](${REPO}/tree/v0.1.0/packages/nexo/src)`,
    `[issues](${REPO}/issues)`,
    `[other](https://github.com/someone/else/blob/v0.1.0/README.md)`,
  ].join('\n')
  expect(pinnedTo(text, '0.2.0')).toBe(
    [
      `[keep](${REPO}/blob/v0.2.0/packages/nexo/src/server/keep/README.md)`,
      `[src](${REPO}/tree/v0.2.0/packages/nexo/src)`,
      `[issues](${REPO}/issues)`,
      `[other](https://github.com/someone/else/blob/v0.1.0/README.md)`,
    ].join('\n'),
  )
})
