import { afterAll, describe, expect, test } from 'bun:test'
import {
  existsSync,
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

const out = mkdtempSync(join(tmpdir(), 'nexo-dist-'))
afterAll(() => rmSync(out, { recursive: true, force: true }))

/** Every file under a folder ending in `extension`. */
function files(dir: string, extension: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith(extension))
    .map((f) => join(dir, f))
}

describe('the package build', () => {
  test('every subpath gets its .js and its .d.ts, shared code once', async () => {
    const build = Bun.spawnSync([
      'bun',
      resolve(import.meta.dir, 'build.ts'),
      `--outdir=${out}`,
    ])
    expect(build.exitCode).toBe(0)
    const js = files(out, '.js')
    const types = files(out, '.d.ts')
    for (const source of await packageModules(PACKAGE)) {
      const built = join(out, source.replace('./src/', '').replace(/\.ts$/, ''))
      expect(js).toContain(`${built}.js`)
      expect(types).toContain(`${built}.d.ts`)
    }
    const defining = js.filter(
      (f) => /class OminoElement\s*\{/.test(readFileSync(f, 'utf8')), // omino's JSX element class, shared by every entry
    )
    expect(defining).toHaveLength(1)
  })

  test('the list is the exports map: every subpath, every piece', async () => {
    const pkg = await Bun.file(join(PACKAGE, 'package.json')).json()
    const listed = await packageModules(PACKAGE)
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

  test('an --outdir that holds an earlier build is built into again, the earlier one replaced', () => {
    const again = mkdtempSync(join(tmpdir(), 'nexo-again-'))
    const buildInto = () =>
      Bun.spawnSync([
        'bun',
        resolve(import.meta.dir, 'build.ts'),
        `--outdir=${again}`,
      ])
    try {
      expect(buildInto().exitCode).toBe(0)
      writeFileSync(join(again, 'server', 'gone.js'), '') // a module an earlier build had
      expect(buildInto().exitCode).toBe(0)
      expect(existsSync(join(again, 'server', 'gone.js'))).toBe(false)
    } finally {
      rmSync(again, { recursive: true, force: true })
    }
  })

  test('an --outdir that holds other files is refused, nothing in it deleted', () => {
    // a folder of someone's own, outside the repository: what a mistyped --outdir would take
    const kept = mkdtempSync(join(tmpdir(), 'nexo-kept-'))
    try {
      writeFileSync(join(kept, 'mine.ts'), '')
      const build = Bun.spawnSync([
        'bun',
        resolve(import.meta.dir, 'build.ts'),
        `--outdir=${kept}`,
      ])
      expect(build.exitCode).not.toBe(0)
      expect(build.stderr.toString()).toContain(`--outdir=${kept}`)
      expect(existsSync(join(kept, 'mine.ts'))).toBe(true)
    } finally {
      rmSync(kept, { recursive: true, force: true })
    }
  })

  test('with --watch, a first build that fails says so and keeps watching', async () => {
    // a folder that can't be made, under a file: building into it fails, for root too
    const holder = mkdtempSync(join(tmpdir(), 'nexo-holder-'))
    const file = join(holder, 'file')
    writeFileSync(file, '')
    const watching = Bun.spawn(
      [
        'bun',
        resolve(import.meta.dir, 'build.ts'),
        '--watch',
        `--outdir=${join(file, 'dist')}`,
      ],
      { stdout: 'pipe', stderr: 'ignore' },
    )
    try {
      const reader = watching.stdout
        .pipeThrough(new TextDecoderStream())
        .getReader()
      let said = ''
      while (!said.includes('bun build failed')) {
        const { value, done } = await reader.read()
        if (done) break
        said += value
      }
      expect(said).toContain('bun build failed')
      await Bun.sleep(300)
      expect(watching.exitCode).toBeNull()
    } finally {
      watching.kill()
      await watching.exited
      rmSync(holder, { recursive: true, force: true })
    }
  })
})
