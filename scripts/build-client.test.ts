import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { clientModules } from '../packages/nexo/src/server/windmill/client-build'

const PACKAGE = resolve(import.meta.dir, '../packages/nexo')
const entries = () => clientModules(PACKAGE)

/** An export the client build makes: the source, and where its build lands. */
type Built = {
  'nexo-built': { types: string; default: string }
  default: string
}

const out = mkdtempSync(join(tmpdir(), 'nexo-built-'))
afterAll(() => rmSync(out, { recursive: true, force: true }))

/** Every .js under a folder. */
function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.js'))
    .map((f) => join(dir, f))
}

describe('the client build', () => {
  test('every nexo-built subpath gets its file, shared code once', async () => {
    const build = Bun.spawnSync([
      'bun',
      resolve(import.meta.dir, 'build-client.ts'),
      `--outdir=${out}`,
    ])
    expect(build.exitCode).toBe(0)
    for (const source of await entries()) {
      const built = source.replace('./src/', '').replace(/\.ts$/, '.js')
      expect(files(out)).toContain(join(out, built))
    }
    const defining = files(out).filter(
      (f) => /class OminoElement\s*\{/.test(readFileSync(f, 'utf8')), // omino's JSX element class, shared by every entry
    )
    expect(defining).toHaveLength(1)
  })

  test('the list is the exports map: every nexo-built subpath, every piece', async () => {
    const pkg = await Bun.file(
      resolve(import.meta.dir, '../packages/nexo/package.json'),
    ).json()
    const marked = Object.values(pkg.exports).filter(
      (target) => typeof target === 'object',
    )
    const listed = await entries()
    expect(listed.length).toBeGreaterThan(marked.length) // patterns grow into pieces
    expect(listed).toContain('./src/client/boat/index.ts')
    expect(listed).toContain('./src/client/panel/pieces/tabs.ts')
    expect(listed).toContain('./src/client/theater/pieces/easing/back.ts')
    expect(listed.filter((source) => source.includes('*'))).toEqual([])
    expect(listed).not.toContain('./src/shared/theater/test-clock.ts') // runs beside the browser
    expect(listed).not.toContain('./src/shared/theater/flashes.ts')
  })

  test('each nexo-built target is its source built: dist/ for src/, .js for .ts', async () => {
    const pkg = await Bun.file(
      resolve(import.meta.dir, '../packages/nexo/package.json'),
    ).json()
    const built = Object.values(pkg.exports as Record<string, Built>).filter(
      (target) => typeof target === 'object',
    )
    expect(built.length).toBeGreaterThan(0)
    for (const target of built) {
      const dist = target.default
        .replace('./src/', './dist/')
        .replace(/\.ts$/, '.js')
      expect(target['nexo-built']).toEqual({
        types: target.default,
        default: dist,
      })
    }
  })
})
