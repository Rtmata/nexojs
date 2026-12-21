/**
 * Independent modules (CONTRIBUTING, Principles 6): no file of a module
 * imports another module's code. A module is a name in the exports map,
 * and all its folders carry that name (`shared/boat/` and `client/boat/`
 * are boat); a folder under `src/` with any other name is shared
 * internals, which every module may import. The one exception is types
 * from line, with `import type`.
 */
import { expect, test } from 'bun:test'
import { dirname, relative, resolve } from 'node:path'

const SRC = resolve(import.meta.dir, '../packages/nexo/src')

const pkg = await Bun.file(`${SRC}/../package.json`).json()
const MODULES = new Set(
  Object.keys(pkg.exports).map((key) => key.slice(2).split('/')[0]!),
)

/** Every import or re-export with a path: static, side-effect only and dynamic. */
const IMPORT =
  /\b(?:(?:import|export)(?<typeOnly>\s+type\b)?\s+[\w\s{},*$]*?\bfrom|import\s*\(?)\s*(?<quote>['"])(?<path>.+?)\k<quote>/g

/** The module a file under `src/` belongs to, or null for shared internals. */
function moduleOf(file: string): string | null {
  const folder = relative(SRC, file).split('/')[1]!
  return MODULES.has(folder) ? folder : null
}

function isShipped(file: string): boolean {
  return !/\.test\.tsx?$|\.fixture\.|\/fixtures\/|\.bench\.ts$/.test(file)
}

test('no module imports another module, except types from line', async () => {
  const crossings: string[] = []
  const files = new Bun.Glob('**/*.{ts,tsx}').scanSync({ cwd: SRC })
  for (const path of [...files].filter(isShipped)) {
    const file = `${SRC}/${path}`
    const from = moduleOf(file)
    if (from === null) continue
    const text = await Bun.file(file).text()
    for (const { groups } of text.matchAll(IMPORT)) {
      if (!groups!.path!.startsWith('.')) continue
      const target = resolve(dirname(file), groups!.path!)
      const to = moduleOf(target)
      if (to === null || to === from) continue
      if (to === 'line' && groups!.typeOnly) continue
      crossings.push(`${path} imports ${relative(SRC, target)}`)
    }
  }
  expect(crossings).toEqual([])
})
