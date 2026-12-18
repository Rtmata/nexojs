import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeChanged } from './output'

const dirs: string[] = []
afterAll(() => Promise.all(dirs.map((d) => rm(d, { recursive: true }))))

const bytes = (text: string) => ({ bytes: new TextEncoder().encode(text) })

describe('writeChanged', () => {
  test('a file that becomes a folder, and a folder that becomes a file, are written over', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'windmill-output-'))
    dirs.push(dir)
    await writeChanged(dir, new Map([['feed', bytes('a file')]]))

    await writeChanged(dir, new Map([['feed/item.html', bytes('in a folder')]]))
    expect(await readFile(join(dir, 'feed/item.html'), 'utf8')).toBe(
      'in a folder',
    )

    await writeChanged(dir, new Map([['feed', bytes('a file again')]]))
    expect(await readFile(join(dir, 'feed'), 'utf8')).toBe('a file again')
  })
  test('a file and a folder of this same build at one path stop the write before it begins, naming both', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'windmill-output-'))
    dirs.push(dir)
    const page = ['feed', bytes('a page')] as const
    const inFolder = ['feed/logo.png', bytes('png')] as const
    for (const files of [
      [page, inFolder],
      [inFolder, page],
    ])
      await expect(writeChanged(dir, new Map(files))).rejects.toThrow(
        'windmill: feed is a file of this build and the folder of feed/logo.png; change one of their paths',
      )
    expect(await readdir(dir)).toEqual([]) // found before anything is written
  })
})
