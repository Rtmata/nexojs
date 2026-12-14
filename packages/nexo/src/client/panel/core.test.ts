import { describe, expect, test } from 'bun:test'
import { dirname, join, relative } from 'node:path'

const here = import.meta.dir

/** Every file a file imports, following relative imports, as paths from panel/. */
async function reached(start: string): Promise<string[]> {
  const seen = new Set<string>()
  const pending = [join(here, start)]
  while (pending.length) {
    const file = pending.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    const code = await Bun.file(file).text()
    for (const [, from] of code.matchAll(/from '(\.[^']+)'/g))
      pending.push(join(dirname(file), from!) + '.ts')
  }
  return [...seen].map((file) => relative(here, file))
}

describe("panel's core", () => {
  test('imports nothing outside panel/, and nothing of the library', async () => {
    const files = [
      ...(await reached('pieces/core.ts')),
      ...(await reached('pieces/params.ts')),
    ]
    const outside = files.filter(
      (file) => file.startsWith('..') || file.startsWith('library/'),
    )
    expect(outside).toEqual([])
  })
})
