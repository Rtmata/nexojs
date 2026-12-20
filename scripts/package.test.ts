/**
 * The package as npm gets it: `npm pack` (its `prepack` builds `dist/`),
 * unpacked into an app's `node_modules`. Every subpath's build exports
 * the names its source does, loaded where it runs: the server's and the
 * shared ones in Bun, the client's and the shared ones in Chromium; the
 * modules that find the package's files from their own place (windmill's
 * Vite plugin, bridge's served script) find them from `dist/` too. And an
 * app that takes the default condition type-checks against the `.d.ts`
 * alone, with a bundler's resolution or Node's, and its JSX runs on Node
 * from `dist/` as on Bun from `src/`.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import type { ExportTarget } from '../packages/nexo/src/server/windmill/package-build'

const ROOT = resolve(import.meta.dir, '..')
const TSC = join(ROOT, 'node_modules/.bin/tsc')

/** Runs a command; its output, or an error with what it said. */
function run(command: string[], cwd: string): string {
  const done = Bun.spawnSync(command, { cwd })
  const said = done.stdout.toString() + done.stderr.toString()
  if (done.exitCode !== 0)
    throw new Error(`${command.join(' ')} failed (${done.exitCode}):\n${said}`)
  return done.stdout.toString()
}

// a file of an earlier build in dist/: the build empties it first, so it is never packed
mkdirSync(join(ROOT, 'packages/nexo/dist'), { recursive: true })
writeFileSync(join(ROOT, 'packages/nexo/dist/left-over.js'), '')

// the tarball, unpacked where an app would have it
const work = mkdtempSync(join(tmpdir(), 'nexo-package-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))
const app = join(work, 'app')
const scope = join(app, 'node_modules/@nexoamigos')
mkdirSync(scope, { recursive: true })
run(['npm', 'pack', `--pack-destination=${work}`], join(ROOT, 'packages/nexo'))
const tarball = readdirSync(work).find((file) => file.endsWith('.tgz'))!
run(['tar', '-xzf', join(work, tarball), '-C', scope], work)
run(['mv', 'package', 'nexo'], scope)
const nexo = join(scope, 'nexo')
symlinkSync(join(ROOT, 'node_modules/@types'), join(app, 'node_modules/@types'))

const pkg = await Bun.file(join(nexo, 'package.json')).json()
/** Every subpath's `[source, build]`, a pattern's pieces each on its own, as in the packed package.json. */
const entries = Object.values(
  pkg.exports as Record<string, ExportTarget>,
).flatMap((target): [string, string][] => {
  if (!target.bun.includes('*')) return [[target.bun, target.default]]
  const [before, after] = target.bun.split('*') as [string, string]
  const glob = new Bun.Glob(`**/*${after}`)
  return [...glob.scanSync({ cwd: join(nexo, before) })].map((piece) => {
    const name = piece.slice(0, -after.length)
    return [`${before}${piece}`, target.default.replace('*', name)]
  })
})

/** The names each entry exports in Bun, sorted, by its source; `pathOf` says which of its two files is loaded. */
async function namesInBun(
  list: [string, string][],
  pathOf: (entry: [string, string]) => string,
) {
  const names: Record<string, string[]> = {}
  for (const entry of list)
    names[entry[0]] = Object.keys(
      await import(join(nexo, pathOf(entry))),
    ).sort()
  return names
}

const onServer = entries.filter(
  ([source]) => !source.startsWith('./src/client/'),
)
const inBrowser = entries.filter(
  ([source]) => !source.startsWith('./src/server/'),
)

describe('the packed package', () => {
  test('it holds the .js and the .d.ts of every subpath, and no test, fixture, bench or file of an earlier build', () => {
    const files = readdirSync(nexo, { recursive: true, encoding: 'utf8' })
    for (const [, built] of entries) {
      expect(files).toContain(built.slice(2))
      expect(files).toContain(built.slice(2).replace(/\.js$/, '.d.ts'))
    }
    expect(
      files.filter((f) => /\.(test|fixture|bench)\.|\/fixtures\//.test(f)),
    ).toEqual([])
    expect(files).not.toContain('dist/left-over.js')
    expect(files).toContain('CHANGELOG.md')
    expect(files).toContain('LICENSE')
  })

  test('in Bun, the build of each server and shared subpath exports what its source does', async () => {
    const source = await namesInBun(onServer, ([source]) => source)
    const built = await namesInBun(onServer, ([, built]) => built)
    expect(built).toEqual(source)
  })

  test('in Chromium, the build of each client and shared subpath exports what its source does', async () => {
    const files = Bun.serve({
      port: 0,
      fetch: (request) =>
        new Response(Bun.file(join(nexo, new URL(request.url).pathname))),
    })
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage()
      await page.goto(new URL('/package.json', files.url).href)
      const built = await page.evaluate(
        async (paths) => {
          const names: Record<string, string[]> = {}
          for (const [source, path] of paths)
            names[source] = Object.keys(await import(path)).sort()
          return names
        },
        // './dist/…' → '/dist/…', from the server's root
        inBrowser.map(([source, build]): [string, string] => [
          source,
          build.slice(1),
        ]),
      )
      const source = await namesInBun(inBrowser, ([source]) => source)
      expect(built).toEqual(source)
    } finally {
      await browser.close()
      files.stop(true)
    }
  })

  test("from dist/, bridge()'s script is found where only src/ has it, and keep serves it", async () => {
    const { bridge } = await import(join(nexo, 'dist/server/bridge/index.js'))
    const { keep } = await import(join(nexo, 'dist/server/keep/index.js'))
    const { boat } = await import(join(nexo, 'dist/shared/boat/index.js'))
    const server = keep({ router: boat() }).use(bridge())
    const script = await server.fetch(
      new Request('http://museo.test/_nexo/bridge.js'),
    )
    expect(script.status).toBe(200)
  })

  test('from dist/, buildNexo() builds the package it is in', async () => {
    const { buildNexo } = await import(
      join(nexo, 'dist/server/windmill/vite.js')
    )
    const builtBoatIndex = join(nexo, 'dist/shared/boat/index.js')
    rmSync(builtBoatIndex)
    await buildNexo().buildStart()
    expect(existsSync(builtBoatIndex)).toBe(true)
  }, 30_000)
})

describe('an app on the default condition', () => {
  // every module's index and a piece, a component in JSX, and a check that the types are real (an `any` would let the wrong call through)
  const modules = Object.keys(pkg.exports).filter((key) => !key.includes('*'))
  const imports = modules.map(
    (key, i) => `import * as m${i} from '@nexoamigos/nexo/${key.slice(2)}'`,
  )
  mkdirSync(join(app, 'src'))
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify({ name: 'app', private: true, type: 'module' }),
  )
  writeFileSync(
    join(app, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ESNext',
        module: 'Preserve',
        moduleResolution: 'bundler',
        lib: ['ESNext', 'DOM', 'DOM.Iterable'],
        types: ['bun'],
        strict: true,
        skipLibCheck: false,
        jsx: 'react-jsx',
        jsxImportSource: '@nexoamigos/nexo/omino',
        rootDir: 'src',
        outDir: 'out',
      },
      include: ['src'],
    }),
  )
  writeFileSync(
    join(app, 'tsconfig.nodenext.json'),
    JSON.stringify({
      extends: './tsconfig.json',
      compilerOptions: { module: 'NodeNext', moduleResolution: 'NodeNext' },
    }),
  )
  writeFileSync(
    join(app, 'src/every.ts'),
    `${imports.join('\n')}
import { tabs } from '@nexoamigos/nexo/panel/tabs'
import { route } from '@nexoamigos/nexo/boat'

export const all = [${modules.map((_, i) => `m${i}`).join(', ')}, tabs]
// @ts-expect-error a route's name is a string
route(1, '/')
`,
  )
  writeFileSync(
    join(app, 'src/greeting.tsx'),
    `import { Component, render } from '@nexoamigos/nexo/omino'

class Greeting extends Component<{ name: string }> {
  template() {
    return <p>Hello, {this.props.name}</p>
  }
}

const page = await render(<Greeting name="Nexo" />)
console.log(await page.text())
`,
  )

  test('TypeScript checks it against the .d.ts alone, the .d.ts themselves too', () => {
    const files = run([TSC, '-p', '.', '--noEmit', '--listFilesOnly'], app)
    expect(files).toContain(join(nexo, 'dist/shared/omino/jsx-runtime.d.ts'))
    expect(files).not.toContain(join(nexo, 'src/'))
    run([TSC, '-p', '.', '--noEmit'], app)
  })

  test("TypeScript checks it with Node's resolution too, nodenext, the .d.ts themselves too", () => {
    run([TSC, '-p', 'tsconfig.nodenext.json', '--noEmit'], app)
  })

  test('its JSX runs on Node from dist/, and on Bun from src/, alike', () => {
    run([TSC, '-p', '.'], app)
    const onNode = run(['node', 'out/greeting.js'], app)
    const onBun = run(['bun', 'src/greeting.tsx'], app)
    expect(onNode).toBe('<!doctype html><p>Hello, Nexo</p>\n')
    expect(onBun).toBe(onNode)
  })
})
