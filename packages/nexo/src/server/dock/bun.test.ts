import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { imagePlaceholder, runBun } from './bun'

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
})
