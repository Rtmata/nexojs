import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bundleForBrowser, imagePlaceholder, runBun } from './bun'

let folder: string

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'dock-'))
  await writeFile(join(folder, 'broken.jpg'), 'not a picture')
})

afterAll(() => rm(folder, { recursive: true }))

describe('dock', () => {
  test('an error dock throws again keeps the one it came from as its cause', async () => {
    const image = await imagePlaceholder(join(folder, 'broken.jpg')).catch(
      (error) => error,
    )
    expect(image.message).toStartWith("dock: can't read the image")
    expect(image.cause).toBeDefined()

    const run = await runBun(['--version'], {
      cwd: join(folder, 'nowhere'),
      output: 'errors',
    }).catch((error) => error)
    expect(run.message).toStartWith('dock: ')
    expect(run.cause).toBeDefined()
  })

  test("a script bundled for the browser reads Nexo from its source, as Bun's runtime does, not from a dist/ that may lag behind it", async () => {
    const nexo = join(folder, 'node_modules', '@nexoamigos', 'nexo')
    await mkdir(join(nexo, 'src'), { recursive: true })
    await mkdir(join(nexo, 'dist'), { recursive: true })
    await writeFile(
      join(nexo, 'package.json'),
      JSON.stringify({
        name: '@nexoamigos/nexo',
        type: 'module',
        exports: {
          './probe': {
            'nexo-source': './src/probe.ts',
            bun: './src/probe.ts',
            types: './dist/probe.d.ts',
            default: './dist/probe.js',
          },
        },
      }),
    )
    await writeFile(
      join(nexo, 'src', 'probe.ts'),
      `export const read = 'source'\n`,
    )
    await writeFile(
      join(nexo, 'dist', 'probe.js'),
      `export const read = 'stale'\n`,
    )
    await writeFile(
      join(folder, 'app.ts'),
      `import { read } from '@nexoamigos/nexo/probe'\nconsole.log(read)\n`,
    )

    const script = await bundleForBrowser(join(folder, 'app.ts'))
    expect(script).toContain('"source"')
    expect(script).not.toContain('"stale"')
  })
})
