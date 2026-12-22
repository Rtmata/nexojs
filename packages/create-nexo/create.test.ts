import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CREATE = join(import.meta.dir, 'index.js')
const LOCAL_NEXO = join(import.meta.dir, '..', 'nexo')
const BUILD_NEXO = join(import.meta.dir, '..', '..', 'scripts', 'build.ts')
// building Nexo, bun install, tsc and a build: far past bun test's 5 s
const PROJECT_STEP_TIMEOUT_MS = 5 * 60 * 1000

const scratch = mkdtempSync(join(tmpdir(), 'create-nexo-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

/** A command's exit code and everything it printed; `input` is what it reads, else it reads nothing. */
function run(
  command: string[],
  { cwd, input }: { cwd: string; input?: string },
) {
  const done = Bun.spawnSync(command, {
    cwd,
    stdin: input === undefined ? 'ignore' : Buffer.from(input),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  return {
    command: command.join(' '),
    exitCode: done.exitCode,
    output: done.stdout.toString() + done.stderr.toString(),
  }
}

/** A new empty folder to run create-nexo in. */
function freshFolder(): string {
  const folder = join(scratch, crypto.randomUUID())
  mkdirSync(folder)
  return folder
}

describe('create-nexo', () => {
  test("with Node, creates the template asked for under the folder's name and says what to run next", () => {
    const cwd = freshFolder()
    const created = run(['node', CREATE, 'my-app', '--template', 'web'], {
      cwd,
    })
    expect(created.exitCode).toBe(0)
    const project = join(cwd, 'my-app')
    expect(
      JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')).name,
    ).toBe('my-app')
    expect(existsSync(join(project, 'src', 'app.tsx'))).toBe(true)
    expect(existsSync(join(project, '.gitignore'))).toBe(true)
    expect(existsSync(join(project, '_gitignore'))).toBe(false)
    expect(created.output).toContain('cd my-app\n  bun install\n  bun run dev')
  })

  test('with Bun, asks for the template until the answer is one', () => {
    const cwd = freshFolder()
    const created = run(['bun', CREATE, 'my-site'], {
      cwd,
      input: 'nope\nstatic\n',
    })
    expect(created.exitCode).toBe(0)
    expect(created.output).toContain('Template (web or static): ')
    expect(
      readFileSync(join(cwd, 'my-site', 'src', 'build.ts'), 'utf8'),
    ).toContain("target: 'static'")
  })

  test('without an answer, creates nothing', () => {
    const cwd = freshFolder()
    const created = run(['bun', CREATE, 'my-site'], { cwd, input: '' })
    expect(created.exitCode).toBe(1)
    expect(created.output).toContain('create-nexo: no template chosen')
    expect(existsSync(join(cwd, 'my-site'))).toBe(false)
  })

  test('refuses a template that does not exist', () => {
    const cwd = freshFolder()
    const created = run(['node', CREATE, 'my-app', '--template', 'blog'], {
      cwd,
    })
    expect(created.exitCode).toBe(1)
    expect(created.output).toContain(
      'create-nexo: there is no template "blog": pick web or static',
    )
  })

  test('never writes into a folder that already has files', () => {
    const cwd = freshFolder()
    mkdirSync(join(cwd, 'my-app'))
    writeFileSync(join(cwd, 'my-app', 'notes.txt'), 'mine')
    const created = run(['node', CREATE, 'my-app', '--template', 'web'], {
      cwd,
    })
    expect(created.exitCode).toBe(1)
    expect(created.output).toContain('create-nexo: my-app already exists')
    expect(readFileSync(join(cwd, 'my-app', 'notes.txt'), 'utf8')).toBe('mine')
  })

  test('refuses a folder whose name cannot be a package name', () => {
    const cwd = freshFolder()
    const created = run(['node', CREATE, 'My App', '--template', 'web'], {
      cwd,
    })
    expect(created.exitCode).toBe(1)
    expect(created.output).toContain(
      `create-nexo: "My App" can't be a package's name`,
    )
  })
})

// Each template as someone gets it: created, installed, checked, tested and
// built. Nexo isn't on npm yet, so the project installs this repo's
// packages/nexo packed as npm would publish it: built as `prepack` builds
// it, and only the files the package lists.
test('npm publishes its package.json as written, its bin kept', () => {
  // npm fixes at publish what `npm pkg fix` fixes, and drops a bin it reads as
  // invalid ('./index.js') with only a warning; asked on a copy, so the answer
  // doesn't hang on which versions the registry already has
  const copy = mkdtempSync(join(scratch, 'package-'))
  for (const file of ['package.json', 'index.js'])
    writeFileSync(join(copy, file), readFileSync(join(import.meta.dir, file)))
  const fixed = run(['npm', 'pkg', 'fix'], { cwd: copy })
  expect(fixed.exitCode).toBe(0)
  expect(readFileSync(join(copy, 'package.json'), 'utf8')).toBe(
    readFileSync(join(import.meta.dir, 'package.json'), 'utf8'),
  )
})

describe('the templates', () => {
  let nexoTarball = ''
  beforeAll(() => {
    const built = run(['bun', BUILD_NEXO], { cwd: LOCAL_NEXO })
    expect(built).toMatchObject({ exitCode: 0 })
    const packed = run(
      [
        'bun',
        'pm',
        'pack',
        '--ignore-scripts',
        '--quiet',
        '--destination',
        scratch,
      ],
      { cwd: LOCAL_NEXO },
    )
    expect(packed).toMatchObject({ exitCode: 0 })
    nexoTarball = packed.output.trim()
  }, PROJECT_STEP_TIMEOUT_MS)

  // each template, and a file its build must write
  test.each([
    ['web', join('dist', 'server', 'index.js')],
    ['static', join('dist', 'public', 'index.html')],
  ])(
    '%s installs, passes tsc and its own tests, and builds %s',
    (template, builtFile) => {
      const cwd = freshFolder()
      expect(
        run(['node', CREATE, 'site', '--template', template], { cwd }).exitCode,
      ).toBe(0)
      const project = join(cwd, 'site')

      // Depend on the packed Nexo
      const manifestPath = join(project, 'package.json')
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      // the Nexo this repo releases: once its version goes up, this fails
      // until the templates ask for the new one
      const nexoVersion = JSON.parse(
        readFileSync(join(LOCAL_NEXO, 'package.json'), 'utf8'),
      ).version
      expect(manifest.dependencies['@nexoamigos/nexo']).toBe(`^${nexoVersion}`)
      manifest.dependencies['@nexoamigos/nexo'] = `file:${nexoTarball}`
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))

      // Each step as the project's README says, stopping at the first that fails
      const steps = [
        ['bun', 'install'],
        ['bun', 'run', 'check'],
        ['bun', 'test'],
        ['bun', 'run', 'build'],
      ]
      for (const step of steps) {
        const ran = run(step, { cwd: project })
        // the whole result, so a failure shows the step and what it printed
        expect(ran).toMatchObject({ exitCode: 0 })
      }
      expect(existsSync(join(project, builtFile))).toBe(true)
    },
    PROJECT_STEP_TIMEOUT_MS,
  )
})
