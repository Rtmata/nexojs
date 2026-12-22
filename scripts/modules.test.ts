/**
 * Independent modules (CONTRIBUTING, Principles 6): no file under `src/`
 * imports a module's code but its own. A module is a name in the exports
 * map, and all its folders carry that name (`shared/boat/` and
 * `client/boat/` are boat); a folder under `src/` with any other name is
 * shared internals, which every module may import and which import no
 * module either. The one exception is types from line, with `import type`.
 */
import { expect, test } from 'bun:test'
import { dirname, relative, resolve } from 'node:path'

const SRC = resolve(import.meta.dir, '../packages/nexo/src')

const pkg = await Bun.file(`${SRC}/../package.json`).json()
const MODULES = new Set(
  Object.keys(pkg.exports).map((key) => key.slice(2).split('/')[0]!),
)

/**
 * Every import or re-export with a path: static, side-effect only and
 * dynamic, comments in its braces included. A static one starts its line,
 * so the examples in doc comments (` *   import ... from`) are not taken.
 */
const IMPORT =
  /(?:^[ \t]*(?:import|export)(?<typeOnly>\s+type\b)?\s+(?:[\w\s{},*$]|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*?\bfrom|^[ \t]*import|\bimport\s*\()\s*(?<quote>['"])(?<specifier>.+?)\k<quote>/gm

/** How files of the package import each other by its name, as Bun resolves it from inside. */
const PACKAGE = '@nexoamigos/nexo/'

/** The module a file under `src/` belongs to, or null for shared internals. */
function moduleOf(file: string): string | null {
  const folder = relative(SRC, file).split('/')[1]!
  return MODULES.has(folder) ? folder : null
}

/**
 * What package.json's "files" leaves out of the npm package under `src/`
 * (its "!src/..." entries); `{,/**}` because a folder left out takes
 * everything in it.
 */
const LEFT_OUT = (pkg.files as string[])
  .filter((entry) => entry.startsWith('!src/'))
  .map((entry) => new Bun.Glob(`${entry.slice('!src/'.length)}{,/**}`))

function isShipped(relativeFile: string): boolean {
  return !LEFT_OUT.some((glob) => glob.match(relativeFile))
}

/** The imports in one file under `src/` that reach another module's code, as `<file> imports <specifier>`. */
function crossingsOf(relativeFile: string, text: string): string[] {
  const file = `${SRC}/${relativeFile}`
  const from = moduleOf(file)
  const crossings: string[] = []
  if (relativeFile.endsWith('.tsx') && from !== 'omino')
    crossings.push(
      `${relativeFile} imports omino's JSX runtime (tsconfig's jsxImportSource)`,
    )
  for (const match of text.matchAll(IMPORT)) {
    const { specifier, typeOnly } = match.groups as {
      specifier: string
      typeOnly?: string
    }
    // node:, bun: and other packages reach no module
    let to: string | null = null
    if (specifier.startsWith(PACKAGE)) to = specifier.split('/')[2]!
    if (specifier.startsWith('.'))
      to = moduleOf(resolve(dirname(file), specifier))
    if (to === null || to === from) continue
    if (to === 'line' && typeOnly) continue
    crossings.push(`${relativeFile} imports ${specifier}`)
  }
  return crossings
}

test("no file imports another module's code, except types from line", async () => {
  const crossings: string[] = []
  const files = new Bun.Glob('**/*.{ts,tsx}').scanSync({ cwd: SRC })
  for (const relativeFile of [...files].filter(isShipped)) {
    const text = await Bun.file(`${SRC}/${relativeFile}`).text()
    crossings.push(...crossingsOf(relativeFile, text))
  }
  expect(crossings).toEqual([])
})

test('a shared internal imports no module either, except types from line', () => {
  const css = 'client/color/css.ts'
  expect(crossingsOf(css, "import { rgb } from '../line/nodes'")).toEqual([
    `${css} imports ../line/nodes`,
  ])
  expect(crossingsOf(css, "import type { Rgb } from '../line/nodes'")).toEqual(
    [],
  )
})

test('an import with comments between its braces is still seen', () => {
  const blur = 'client/glass/blur.ts'
  const lineComment = "import {\n  a, // why\n} from '../cable/x'"
  const blockComment = "import { /* c */ a } from '../cable/x'"
  expect(crossingsOf(blur, lineComment)).toEqual([`${blur} imports ../cable/x`])
  expect(crossingsOf(blur, blockComment)).toEqual([
    `${blur} imports ../cable/x`,
  ])
})

test("an import by the package's name reaches that module, types from line excepted", () => {
  const pass = 'client/cable/pass.ts'
  const value = "import { FILTER_POSITION } from '@nexoamigos/nexo/line'"
  const types = "import type { Rect } from '@nexoamigos/nexo/line'"
  expect(crossingsOf(pass, value)).toEqual([
    `${pass} imports @nexoamigos/nexo/line`,
  ])
  expect(crossingsOf(pass, types)).toEqual([])
  expect(crossingsOf(pass, ` *   ${value}`)).toEqual([])
})

test("a .tsx outside omino imports omino's JSX runtime without saying so", () => {
  expect(crossingsOf('client/glass/blur.tsx', '')).toEqual([
    "client/glass/blur.tsx imports omino's JSX runtime (tsconfig's jsxImportSource)",
  ])
  expect(crossingsOf('client/omino/mount.tsx', '')).toEqual([])
})
