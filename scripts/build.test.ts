import { afterAll, describe, expect, test } from 'bun:test'
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  packageModules,
  type ExportTarget,
} from '../packages/nexo/src/server/windmill/package-build'

const PACKAGE = resolve(import.meta.dir, '../packages/nexo')
const entries = () => packageModules(PACKAGE)

const out = mkdtempSync(join(tmpdir(), 'nexo-dist-'))
afterAll(() => rmSync(out, { recursive: true, force: true }))

/** Every file under a folder ending in `extension`. */
function files(dir: string, extension: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith(extension))
    .map((f) => join(dir, f))
}

describe('the package build', () => {
  test('every subpath gets its .js and its .d.ts, shared code once, and no file of an earlier build is left', async () => {
    writeFileSync(join(out, 'left-over.js'), '')
    const build = Bun.spawnSync([
      'bun',
      resolve(import.meta.dir, 'build.ts'),
      `--outdir=${out}`,
    ])
    expect(build.exitCode).toBe(0)
    const js = files(out, '.js')
    const types = files(out, '.d.ts')
    for (const source of await entries()) {
      const built = join(out, source.replace('./src/', '').replace(/\.ts$/, ''))
      expect(js).toContain(`${built}.js`)
      expect(types).toContain(`${built}.d.ts`)
    }
    expect(js).not.toContain(join(out, 'left-over.js'))
    const defining = js.filter(
      (f) => /class OminoElement\s*\{/.test(readFileSync(f, 'utf8')), // omino's JSX element class, shared by every entry
    )
    expect(defining).toHaveLength(1)
  })

  test('the list is the exports map: every subpath, every piece', async () => {
    const pkg = await Bun.file(join(PACKAGE, 'package.json')).json()
    const listed = await entries()
    expect(listed.length).toBeGreaterThan(Object.keys(pkg.exports).length) // patterns grow into pieces
    expect(listed).toContain('./src/client/boat/index.ts')
    expect(listed).toContain('./src/client/panel/pieces/tabs.ts')
    expect(listed).toContain('./src/client/theater/pieces/easing/back.ts')
    expect(listed).toContain('./src/server/keep/index.ts')
    expect(listed).toContain('./src/shared/theater/test-clock.ts')
    expect(listed.filter((source) => source.includes('*'))).toEqual([])
  })

  test('each subpath: nexo-source and bun are its source, types and default its build in dist/', async () => {
    const pkg = await Bun.file(join(PACKAGE, 'package.json')).json()
    for (const target of Object.values(
      pkg.exports as Record<string, ExportTarget>,
    )) {
      const built = target.bun.replace('./src/', './dist/').replace(/\.ts$/, '')
      expect(Object.keys(target)).toEqual([
        'nexo-source',
        'bun',
        'types',
        'default',
      ]) // in this order: the first condition that matches wins
      expect(target.bun).toMatch(/^\.\/src\/.*\.ts$/)
      expect(target['nexo-source']).toBe(target.bun)
      expect(target.types).toBe(`${built}.d.ts`)
      expect(target.default).toBe(`${built}.js`)
    }
  })
})
