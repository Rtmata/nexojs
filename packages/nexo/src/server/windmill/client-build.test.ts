import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clientBuildPlugin, watchClient } from './client-build'

let pkg: string

/** Writes a file, making its folders. */
async function put(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

/** A file's text, or `null` while it doesn't exist. */
async function textOf(path: string): Promise<string | null> {
  return readFile(path, 'utf8').catch(() => null)
}

/** Waits until a file's text holds `part`, for at most `ms`; says whether it did. */
async function appears(path: string, part: string, ms: number) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if ((await textOf(path))?.includes(part)) return true
    await Bun.sleep(25)
  }
  return false
}

// a package in small: one client subpath, one pattern of pieces, one server-only path
beforeAll(async () => {
  pkg = await mkdtemp(join(tmpdir(), 'nexo-client-build-'))
  const built = (source: string) => ({
    'nexo-built': {
      types: source,
      default: source.replace('./src/', './dist/').replace('.ts', '.js'),
    },
    default: source,
  })
  await put(
    join(pkg, 'package.json'),
    JSON.stringify({
      name: 'fake-nexo',
      type: 'module',
      exports: {
        './a': built('./src/a.ts'),
        './b/*': built('./src/b/pieces/*.ts'),
        './server': './src/server.ts',
      },
    }),
  )
  await put(join(pkg, 'src/a.ts'), `export const word = 'first'\n`)
  await put(join(pkg, 'src/b/pieces/x.ts'), `export const x = 1\n`)
  await put(join(pkg, 'src/server.ts'), `export const port = 3000\n`)
})
afterAll(() => rm(pkg, { recursive: true, force: true }))

describe('nexoClient, the Vite plugin', () => {
  test("adds nexo-built to Vite's client conditions, keeping Vite's own", () => {
    const plugin = clientBuildPlugin(pkg)
    expect(plugin.config({}, { command: 'serve' })).toEqual({
      resolve: {
        conditions: [
          'nexo-built',
          'module',
          'browser',
          'development|production',
        ],
      },
    })
  })

  test('adds only nexo-built when the app lists its own conditions', () => {
    const plugin = clientBuildPlugin(pkg)
    const app = { resolve: { conditions: ['custom', 'browser'] } }
    expect(plugin.config(app, { command: 'build' })).toEqual({
      resolve: { conditions: ['nexo-built'] },
    })
  })

  test('builds every client subpath once when Vite starts', async () => {
    const plugin = clientBuildPlugin(pkg)
    plugin.config({}, { command: 'build' })
    await plugin.buildStart()
    expect(await textOf(join(pkg, 'dist/a.js'))).toContain('first')
    expect(await textOf(join(pkg, 'dist/b/pieces/x.js'))).not.toBeNull()
    expect(await textOf(join(pkg, 'dist/server.js'))).toBeNull()

    // a second buildStart (another environment) builds nothing again
    await rm(join(pkg, 'dist'), { recursive: true })
    await plugin.buildStart()
    expect(await textOf(join(pkg, 'dist/a.js'))).toBeNull()
    await plugin.closeBundle()
  })

  test('in dev, rebuilds on a source change until Vite closes', async () => {
    const plugin = clientBuildPlugin(pkg)
    plugin.config({}, { command: 'serve' })
    await plugin.buildStart()
    const a = join(pkg, 'dist/a.js')

    await put(join(pkg, 'src/a.ts'), `export const word = 'second'\n`)
    expect(await appears(a, 'second', 5000)).toBe(true)

    await plugin.closeBundle()
    await put(join(pkg, 'src/a.ts'), `export const word = 'third'\n`)
    expect(await appears(a, 'third', 1000)).toBe(false)
  })

  test("in dev, a new piece and a new subpath in exports are built too, from Vite's own process", async () => {
    const plugin = clientBuildPlugin(pkg)
    plugin.config({}, { command: 'serve' })
    await plugin.buildStart()
    const manifest = join(pkg, 'package.json')
    const before = await readFile(manifest, 'utf8')
    try {
      await put(
        join(pkg, 'src/b/pieces/y.ts'),
        `export const y = 'new piece'\n`,
      )
      expect(
        await appears(join(pkg, 'dist/b/pieces/y.js'), 'new piece', 5000),
      ).toBe(true)

      await put(join(pkg, 'src/c.ts'), `export const c = 'new subpath'\n`)
      const exports = JSON.parse(before).exports
      exports['./c'] = {
        'nexo-built': { types: './src/c.ts', default: './dist/c.js' },
        default: './src/c.ts',
      }
      await put(manifest, JSON.stringify({ ...JSON.parse(before), exports }))
      expect(await appears(join(pkg, 'dist/c.js'), 'new subpath', 5000)).toBe(
        true,
      )
    } finally {
      await plugin.closeBundle()
      await put(manifest, before)
      await rm(join(pkg, 'src/b/pieces/y.ts'))
      await rm(join(pkg, 'src/c.ts'))
    }
  })

  test('a burst of changes is built once', async () => {
    const stop = new AbortController()
    const codes: number[] = []
    const stopped = watchClient(pkg, {
      outdir: 'dist',
      signal: stop.signal,
      built: (code) => codes.push(code),
    })
    for (const word of ['one', 'two', 'three', 'four', 'five'])
      await put(join(pkg, 'src/a.ts'), `export const word = '${word}'\n`)
    expect(await appears(join(pkg, 'dist/a.js'), 'five', 5000)).toBe(true)
    await Bun.sleep(300)
    stop.abort()
    await stopped

    expect(codes).toEqual([0])
  })

  test('a build that throws (package.json half saved) is said with its error and a failing code, and the next change builds again', async () => {
    const said = spyOn(console, 'error').mockImplementation(() => {})
    const manifest = join(pkg, 'package.json')
    const before = await readFile(manifest, 'utf8')
    const stop = new AbortController()
    const codes: number[] = []
    const stopped = watchClient(pkg, {
      outdir: 'dist',
      signal: stop.signal,
      built: (code) => codes.push(code),
    })
    try {
      await put(manifest, before.slice(0, 20))
      const end = Date.now() + 5000
      while (codes.length === 0 && Date.now() < end) await Bun.sleep(25)
      expect(codes[0]).not.toBe(0)
      expect(String(said.mock.calls[0]?.[0])).toStartWith('windmill: ')

      await put(manifest, before)
      await put(join(pkg, 'src/a.ts'), `export const word = 'again'\n`)
      expect(await appears(join(pkg, 'dist/a.js'), 'again', 5000)).toBe(true)
    } finally {
      stop.abort()
      await stopped
      said.mockRestore()
      await put(manifest, before)
      await put(join(pkg, 'src/a.ts'), `export const word = 'first'\n`)
    }
  })

  test('a build that fails stops Vite, saying where to look', async () => {
    await put(join(pkg, 'src/a.ts'), `export const word = \n`)
    const plugin = clientBuildPlugin(pkg)
    plugin.config({}, { command: 'build' })
    await expect(plugin.buildStart()).rejects.toThrow(
      /^windmill: nexoClient: bun build failed/,
    )
    await put(join(pkg, 'src/a.ts'), `export const word = 'first'\n`)
  })
})
